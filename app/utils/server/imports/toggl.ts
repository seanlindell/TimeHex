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
    return [...csvRecords(source)].map(record => record.Cells);
}

/**
 * The non-blank records one at a time, numbered as in the file (blank
 * records count). Fields are slices of the source rather than built a
 * character at a time, and a record is let go once the caller has used it,
 * so a 16 MiB file never holds more than the source and the current record.
 */
function* csvRecords(source: string): Generator<{ Row: number; Cells: string[] }> {
    if (Buffer.byteLength(source, "utf8") > MAX_CSV_BYTES) throw new ImportValidationError("CSV must be at most 16 MiB.");
    // PostgreSQL text cannot hold NUL, so a row carrying one would fail only at the commit.
    if (source.includes("\u0000")) throw new ImportValidationError("CSV contains a NUL character, which can't be stored. Remove it and upload again.");
    const text = source.replace(/^\uFEFF/, "");
    const n = text.length;
    let i = 0, recordNumber = 0, kept = 0;
    let row: string[] = [];
    for (;;) {
        let value: string;
        if (text[i] === '"') {
            // Quoted: up to the closing quote, a doubled quote standing for one.
            value = "";
            let segment = i + 1;
            for (;;) {
                const quote = text.indexOf('"', segment);
                if (quote === -1) throw new ImportValidationError("CSV has an unclosed quoted field.");
                if (text[quote + 1] === '"') { value += text.slice(segment, quote + 1); segment = quote + 2; continue; }
                value += text.slice(segment, quote);
                i = quote + 1;
                break;
            }
            if (i < n && text[i] !== "," && text[i] !== "\n" && text[i] !== "\r") throw new ImportValidationError(`Malformed CSV near record ${recordNumber + 1}.`);
        } else {
            let end = i;
            while (end < n && text[end] !== "," && text[end] !== "\n" && text[end] !== "\r") {
                if (text[end] === '"') throw new ImportValidationError(`Malformed CSV near record ${recordNumber + 1}.`);
                end++;
            }
            value = text.slice(i, end);
            i = end;
        }
        if (row.length === MAX_CSV_COLUMNS) throw new ImportValidationError(`CSV record ${recordNumber + 1} has more than ${MAX_CSV_COLUMNS} columns.`);
        row.push(value);
        if (text[i] === ",") { i++; continue; }
        // A line break or the end of the file ends the record.
        recordNumber++;
        if (row.some((cell) => cell.trim() !== "")) {
            if (++kept > MAX_IMPORT_ROWS + 1) throw new ImportValidationError("CSV exceeds 100,000 entries. Export a smaller date range.");
            yield { Row: recordNumber, Cells: row };
        }
        row = [];
        if (i >= n) return;
        i += text[i] === "\r" && text[i + 1] === "\n" ? 2 : 1;
        if (i >= n) return;
    }
}

export function validateOptions(value: unknown): asserts value is ImportOptions {
    const o = value as Partial<ImportOptions> | null;
    if (!o || !["yyyy-MM-dd", "MM/dd/yyyy", "dd/MM/yyyy", "dd.MM.yyyy", "yyyy/MM/dd"].includes(o.DateFormat ?? "")
        || typeof o.IncludeClient !== "boolean" || !["reject", "earlier", "later"].includes(o.Overlap ?? ""))
        throw new ImportValidationError("Choose a supported date format, client grouping and DST overlap policy.");
}

/**
 * The Luxon pattern each date-format option parses with. Single-letter month
 * and day tokens take one or two digits, so `1/5/2024` (what a spreadsheet
 * leaves after re-saving the export) reads the same as `01/05/2024`, while
 * the field order stays the one the person chose.
 */
const DATE_PATTERNS: Record<ImportOptions["DateFormat"], string> = {
    "yyyy-MM-dd": "yyyy-M-d",
    "MM/dd/yyyy": "M/d/yyyy",
    "dd/MM/yyyy": "d/M/yyyy",
    "dd.MM.yyyy": "d.M.yyyy",
    "yyyy/MM/dd": "yyyy/M/d",
};

/**
 * Toggl's Duration cell in seconds, with the most it can be off by its own
 * rounding: `H:mm:ss` (the Improved and Classic settings) is exact, and
 * decimal hours (`1.50`, the Decimal setting) are rounded to their last digit.
 * Null for a format this importer does not read.
 */
function parseDuration(text: string): { seconds: number; tolerance: number } | null {
    const clock = /^(\d+):([0-5]\d):([0-5]\d)$/.exec(text);
    if (clock) return { seconds: Number(clock[1]) * 3600 + Number(clock[2]) * 60 + Number(clock[3]), tolerance: 0 };
    const decimal = /^(\d+)(?:\.(\d{1,6}))?$/.exec(text);
    if (decimal) return { seconds: Number(text) * 3600, tolerance: 1800 / 10 ** (decimal[2]?.length ?? 0) };
    return null;
}

// Consecutive rows in a Detailed export usually share a calendar date.
// Keep just the last parse within this file, including invalid dates.
function dateParser(format: ImportOptions["DateFormat"]) {
    let last: { text: string; date: DateTime } | undefined;
    return (text: string) => {
        if (last?.text !== text) {
            last = { text, date: DateTime.fromFormat(text, DATE_PATTERNS[format], { zone: "utc", locale: "en-US" }) };
        }
        return last.date;
    };
}

function localTime(datePart: DateTime, time: string, zone: string, options: ImportOptions) {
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
    const chosen = options.Overlap === "later" ? offsets.at(-1)! : offsets[0]!;
    return {
        wall: chosen.toFormat("yyyy-MM-dd HH:mm:ss"),
        seconds: chosen.toSeconds(),
        occurrence: offsets.length > 1 ? options.Overlap : null,
    };
}

/** Records normalized between yields to the event loop in `normalizeTogglYielding`. */
const RECORDS_PER_SLICE = 250;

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
    const records = csvRecords(csv);
    const header = records.next();
    const headers = header.done ? [] : header.value.Cells.map((s) => s.trim().toLowerCase());
    if (new Set(headers).size !== headers.length) throw new ImportValidationError("CSV contains duplicate column names.");
    for (const required of ["start date", "start time", "end date", "end time"])
        if (!headers.includes(required)) throw new ImportValidationError(`Missing required column: ${required}. Use Toggl's Detailed CSV export.`);
    const columns = new Map(headers.map((name, index) => [name, index]));
    const parseDate = dateParser(options.DateFormat);
    const entries: ImportEntry[] = [], errors: string[] = [];
    let errorCount = 0;
    const seen = new Set<string>();
    let duplicates = 0;
    let rows = 0;
    for (const { Cells: record, Row } of records) {
        if (rows > 0 && rows % RECORDS_PER_SLICE === 0) yield;
        rows++;
        try {
            if (record.length !== headers.length) throw new ImportValidationError("Column count does not match the header.");
            const get = (name: string) => record[columns.get(name) ?? -1]?.trim() ?? "";
            const startLocal = localTime(parseDate(get("start date")), get("start time"), zone, options);
            const endLocal = localTime(parseDate(get("end date")), get("end time"), zone, options);
            const start = startLocal.seconds, end = endLocal.seconds;
            // One file-wide earlier/later choice cannot place an entry that runs
            // from one occurrence of a repeated hour into the other (01:15 EDT to
            // 01:45 EST is 90 minutes, not 30). Toggl's Duration column tells, so
            // a repeated-hour row whose Duration can't be read is refused rather
            // than imported on a guess (#289, REC-1).
            const durationText = get("duration");
            if ((startLocal.occurrence || endLocal.occurrence) && durationText !== "") {
                const duration = parseDuration(durationText);
                if (!duration)
                    throw new ImportValidationError("Its times fall in a repeated clock-change hour and its Duration isn't in a format TimeHex reads (H:mm:ss or decimal hours); export with Toggl's Improved duration format.");
                if (Math.abs(end - start - duration.seconds) >= Math.max(60, duration.tolerance))
                    throw new ImportValidationError("Its times fall in a repeated clock-change hour and don't match its Duration with the chosen occurrence; correct the times in the CSV.");
            }
            // The same limits as an entry saved any other way (2000 onwards, at most 31 days, ending at most 7 days ahead).
            const problem = entryIntervalProblem(start, end, nowSeconds);
            if (problem) throw new ImportValidationError(`${problem}.`);
            const description = record[columns.get("description") ?? -1] ?? "";
            if ([...description].length > 255) throw new ImportValidationError("Description exceeds TimeHex's 255-character limit; shorten it in the CSV.");
            const tags = [...new Set(get("tags").split(/[,;]/).map((s) => s.trim()).filter(Boolean))].sort();
            if (tags.length > 100) throw new ImportValidationError("An entry may have at most 100 tags.");
            const project = get("project"), client = get("client");
            const fingerprint = digest(["toggl-v1", get("user"), get("email"), client, project, get("task"), description, [startLocal.wall, startLocal.occurrence], [endLocal.wall, endLocal.occurrence], tags]);
            if (seen.has(fingerprint)) { duplicates++; continue; }
            seen.add(fingerprint);
            // JSON tuple keys cannot collide when names themselves contain slashes.
            entries.push({ Row, Fingerprint: fingerprint, Project: JSON.stringify(options.IncludeClient ? [client, project] : [project]), Tags: tags, Description: description, StartTime: start, EndTime: end });
        } catch (error) {
            errorCount++;
            if (errors.length < 50) errors.push(`Record ${Row}: ${(error as Error).message}`);
        }
    }
    if (!rows) throw new ImportValidationError("CSV contains no entries.");
    return { entries, errors, errorCount, duplicates, rows };
}
