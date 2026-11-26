import { createHash } from "node:crypto";
import { DateTime } from "luxon";
import type { ImportEntry, ImportOptions } from "~~/shared/types/view/ImportView";
import { entryIntervalProblem } from "~~/shared/utils/entryBounds";

export class ImportValidationError extends Error {}

export const MAX_CSV_BYTES = 16 * 1024 * 1024;
export const MAX_IMPORT_ROWS = 100000;
/** Toggl's Detailed export has about 15 columns; a record far wider is malformed. */
export const MAX_CSV_COLUMNS = 256;
export const digest = (value: unknown): string => createHash("sha256").update(JSON.stringify(value)).digest("hex");

/** RFC 4180 comma-delimited records, including CRLF, escaped quotes and embedded newlines. */
export function parseCsv(source: string): string[][] {
    return parseCsvRecords(source).map(record => record.Cells);
}

function parseCsvRecords(source: string): { Row: number; Cells: string[] }[] {
    if (Buffer.byteLength(source, "utf8") > MAX_CSV_BYTES) throw new ImportValidationError("CSV must be at most 16 MiB.");
    // PostgreSQL text cannot hold NUL, so a row carrying one would fail only at the commit.
    if (source.includes("\u0000")) throw new ImportValidationError("CSV contains a NUL character, which can't be stored. Remove it and upload again.");
    const text = source.replace(/^\uFEFF/, "");
    const rows: { Row: number; Cells: string[] }[] = [];
    let recordNumber = 0;
    let row: string[] = [], field = "", quoted = false, closed = false;
    const cell = () => {
        if (row.length === MAX_CSV_COLUMNS) throw new ImportValidationError(`CSV record ${recordNumber + 1} has more than ${MAX_CSV_COLUMNS} columns.`);
        row.push(field); field = ""; closed = false;
    };
    const record = () => {
        cell();
        recordNumber++;
        if (row.some((value) => value.trim() !== "")) rows.push({ Row: recordNumber, Cells: row });
        row = [];
        if (rows.length > MAX_IMPORT_ROWS + 1) throw new ImportValidationError("CSV exceeds 100,000 entries. Export a smaller date range.");
    };
    for (let i = 0; i < text.length; i++) {
        const c = text[i]!;
        if (quoted) {
            if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
            else if (c === '"') { quoted = false; closed = true; }
            else field += c;
        } else if (c === ",") cell();
        else if (c === "\n" || c === "\r") { record(); if (c === "\r" && text[i + 1] === "\n") i++; }
        else if (c === '"' && field === "" && !closed) quoted = true;
        else {
            if (closed || c === '"') throw new ImportValidationError(`Malformed CSV near record ${recordNumber + 1}.`);
            field += c;
        }
    }
    if (quoted) throw new ImportValidationError("CSV has an unclosed quoted field.");
    if (field !== "" || row.length > 0 || closed) record();
    return rows;
}

export function validateOptions(value: unknown): asserts value is ImportOptions {
    const o = value as Partial<ImportOptions> | null;
    if (!o || !["yyyy-MM-dd", "MM/dd/yyyy", "dd/MM/yyyy", "dd.MM.yyyy", "yyyy/MM/dd"].includes(o.DateFormat ?? "")
        || typeof o.IncludeClient !== "boolean" || !["reject", "earlier", "later"].includes(o.Overlap ?? ""))
        throw new ImportValidationError("Choose a supported date format, client grouping and DST overlap policy.");
}

function localTime(date: string, time: string, zone: string, options: ImportOptions): { seconds: number; occurrence: string | null } {
    const datePart = DateTime.fromFormat(date.trim(), options.DateFormat, { zone: "utc", locale: "en-US" });
    const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?$/i.exec(time.trim());
    if (!datePart.isValid || datePart.year < 1900 || datePart.year > 2100 || !match) throw new ImportValidationError("Invalid date/time for the selected format (years 1900–2100).");
    let hour = Number(match[1]);
    const minute = Number(match[2]), second = Number(match[3] ?? 0), period = match[4]?.toUpperCase();
    if (minute > 59 || second > 59 || (period ? hour < 1 || hour > 12 : hour > 23)) throw new ImportValidationError("Invalid clock time.");
    if (period) hour = hour % 12 + (period === "PM" ? 12 : 0);
    const dt = DateTime.fromObject({ year: datePart.year, month: datePart.month, day: datePart.day, hour, minute, second }, { zone });
    // Luxon shifts gap times forward. Round-trip the wall clock to detect that.
    if (!dt.isValid || dt.toISODate() !== datePart.toISODate() || dt.hour !== hour || dt.minute !== minute || dt.second !== second)
        throw new ImportValidationError("Nonexistent local time in a DST gap. Correct the source time before importing.");
    const offsets = dt.getPossibleOffsets().sort((a, b) => a.toSeconds() - b.toSeconds());
    if (offsets.length > 1 && options.Overlap === "reject") throw new ImportValidationError("Ambiguous DST time. Select earlier or later occurrence and review again.");
    return {
        seconds: (options.Overlap === "later" ? offsets.at(-1)! : offsets[0]!).toSeconds(),
        occurrence: offsets.length > 1 ? options.Overlap : null,
    };
}

/** Records normalized between yields to the event loop in `normalizeTogglYielding`. */
const RECORDS_PER_SLICE = 1000;

/**
 * Adapter output is source-neutral. Further adapters can feed the same
 * planner/committer. Synchronous; the server uses `normalizeTogglYielding`.
 */
export function normalizeToggl(csv: string, zone: string, options: ImportOptions, nowSeconds = Math.floor(Date.now() / 1000)) {
    const steps = normalizeSteps(csv, zone, options, nowSeconds);
    for (;;) {
        const step = steps.next();
        if (step.done) return step.value;
    }
}

/**
 * `normalizeToggl`, yielding to the event loop every `RECORDS_PER_SLICE`
 * records: a 100,000-row file takes seconds of CPU, which would otherwise
 * stall every other request the process is serving.
 */
export async function normalizeTogglYielding(csv: string, zone: string, options: ImportOptions, nowSeconds = Math.floor(Date.now() / 1000)) {
    const steps = normalizeSteps(csv, zone, options, nowSeconds);
    for (;;) {
        const step = steps.next();
        if (step.done) return step.value;
        await new Promise<void>((resume) => setImmediate(resume));
    }
}

function* normalizeSteps(csv: string, zone: string, options: ImportOptions, nowSeconds: number) {
    validateOptions(options);
    if (!DateTime.now().setZone(zone).isValid) throw new ImportValidationError("Your configured timezone is invalid.");
    const records = parseCsvRecords(csv);
    const headers = records.shift()?.Cells.map((s) => s.trim().toLowerCase()) ?? [];
    if (new Set(headers).size !== headers.length) throw new ImportValidationError("CSV contains duplicate column names.");
    for (const required of ["start date", "start time", "end date", "end time"])
        if (!headers.includes(required)) throw new ImportValidationError(`Missing required column: ${required}. Use Toggl's Detailed CSV export.`);
    if (!records.length) throw new ImportValidationError("CSV contains no entries.");
    const entries: ImportEntry[] = [], errors: string[] = [];
    let errorCount = 0;
    const seen = new Set<string>();
    let duplicates = 0;
    for (const [index, { Cells: record, Row }] of records.entries()) {
        if (index > 0 && index % RECORDS_PER_SLICE === 0) yield;
        try {
            if (record.length !== headers.length) throw new ImportValidationError("Column count does not match the header.");
            const get = (name: string) => record[headers.indexOf(name)]?.trim() ?? "";
            const startLocal = localTime(get("start date"), get("start time"), zone, options);
            const endLocal = localTime(get("end date"), get("end time"), zone, options);
            const start = startLocal.seconds, end = endLocal.seconds;
            // One file-wide earlier/later choice cannot place an entry that runs
            // from one occurrence of a repeated hour into the other (01:15 EDT to
            // 01:45 EST is 90 minutes, not 30). Toggl's Duration column tells.
            const duration = /^(\d+):([0-5]\d):([0-5]\d)$/.exec(get("duration"));
            if ((startLocal.occurrence || endLocal.occurrence) && duration
                && Math.abs(end - start - (Number(duration[1]) * 3600 + Number(duration[2]) * 60 + Number(duration[3]))) >= 60)
                throw new ImportValidationError("Its times fall in a repeated clock-change hour and don't match its Duration with the chosen occurrence; correct the times in the CSV.");
            // The same limits as an entry saved any other way (2000 onwards, at most 31 days, ending at most 7 days ahead).
            const problem = entryIntervalProblem(start, end, nowSeconds);
            if (problem) throw new ImportValidationError(`${problem}.`);
            const description = record[headers.indexOf("description")] ?? "";
            if ([...description].length > 255) throw new ImportValidationError("Description exceeds TimeHex's 255-character limit; shorten it in the CSV.");
            const tags = [...new Set(get("tags").split(/[,;]/).map((s) => s.trim()).filter(Boolean))].sort();
            if (tags.length > 100) throw new ImportValidationError("An entry may have at most 100 tags.");
            const project = get("project"), client = get("client");
            const wall = (seconds: number) => DateTime.fromSeconds(seconds, { zone }).toFormat("yyyy-MM-dd HH:mm:ss");
            const fingerprint = digest(["toggl-v1", get("user"), get("email"), client, project, get("task"), description, [wall(start), startLocal.occurrence], [wall(end), endLocal.occurrence], tags]);
            if (seen.has(fingerprint)) { duplicates++; continue; }
            seen.add(fingerprint);
            // JSON tuple keys cannot collide when names themselves contain slashes.
            entries.push({ Row, Fingerprint: fingerprint, Project: JSON.stringify(options.IncludeClient ? [client, project] : [project]), Tags: tags, Description: description, StartTime: start, EndTime: end });
        } catch (error) {
            errorCount++;
            if (errors.length < 50) errors.push(`Record ${Row}: ${(error as Error).message}`);
        }
    }
    return { entries, errors, errorCount, duplicates, rows: records.length };
}
