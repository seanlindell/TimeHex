import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DateTime } from "luxon";
import { normalizeToggl, normalizeTogglYielding, parseCsv } from "~~/app/utils/server/imports/toggl";
import { planTargets, sourcesFor } from "~~/app/utils/server/imports/planner";
import type { ImportOptions } from "~~/shared/types/view/ImportView";
const fixture = (name: string) => readFileSync(`test/fixtures/${name}`, "utf8");
const options: ImportOptions = { DateFormat: "yyyy-MM-dd", IncludeClient: false, Overlap: "reject" };
const csv = (date: string, start: string, end: string) => `Start date,Start time,End date,End time\n${date},${start},${date},${end}`;

describe("Toggl parser/normalizer", () => {
    it("reads realistic Detailed exports, embedded newlines/escaped quotes, optional fields and both tag separators", () => {
        const parsed = normalizeToggl('\uFEFF' + fixture("toggl-detailed.csv").replace(/\n/g, "\r\n"), "America/New_York", options);
        expect(parsed.errorCount).toBe(0);
        expect(parsed.entries).toHaveLength(2);
        expect(parsed.entries[0]).toMatchObject({ Description: 'Planning, research\r\nand "notes"', Tags: ["deep work", "planning", "review"], Project: '["Website"]' });
        expect(parsed.entries[0]!.EndTime - parsed.entries[0]!.StartTime).toBe(5400);
        expect(DateTime.fromSeconds(parsed.entries[0]!.StartTime, { zone: "utc" }).toISO()).toContain("2024-01-16T04:30");
    });
    it("accepts reordered/missing optional columns, a selected locale date format and 12h clocks", () => {
        const parsed = normalizeToggl(fixture("toggl-locale.csv"), "Europe/London", { ...options, DateFormat: "dd/MM/yyyy" });
        expect(parsed.errorCount).toBe(0);
        expect(parsed.entries[0]!.EndTime - parsed.entries[0]!.StartTime).toBe(3600);
    });
    it.each([['MM/dd/yyyy', '01/15/2024'], ['dd.MM.yyyy', '15.01.2024'], ['yyyy/MM/dd', '2024/01/15']] as const)("supports %s", (DateFormat, date) => {
        expect(normalizeToggl(csv(date, "09:00", "10:00"), "utc", { ...options, DateFormat }).errorCount).toBe(0);
    });
    // #289 (DAT-8): a spreadsheet that re-saves the export drops the leading zeros.
    it.each([
        ["MM/dd/yyyy", "1/5/2024"],
        ["dd/MM/yyyy", "5/1/2024"],
        ["dd.MM.yyyy", "5.1.2024"],
        ["yyyy/MM/dd", "2024/1/5"],
        ["yyyy-MM-dd", "2024-1-5"],
    ] as const)("reads an unpadded %s date (%s) as 5 January 2024", (DateFormat, date) => {
        const parsed = normalizeToggl(csv(date, "09:00", "10:00"), "utc", { ...options, DateFormat });
        expect(parsed.errors).toEqual([]);
        expect(parsed.entries[0]!.StartTime).toBe(Date.UTC(2024, 0, 5, 9) / 1000);
    });
    it("still refuses a date in the wrong field order for the chosen format", () => {
        expect(normalizeToggl(csv("2024-1-5", "09:00", "10:00"), "utc", { ...options, DateFormat: "MM/dd/yyyy" }).errorCount).toBe(1);
        expect(normalizeToggl(csv("13/5/2024", "09:00", "10:00"), "utc", { ...options, DateFormat: "MM/dd/yyyy" }).errorCount).toBe(1);
    });
    it("does not guess ambiguous numeric dates", () => {
        const source = csv("01/02/2024", "09:00", "10:00");
        const us = normalizeToggl(source, "utc", { ...options, DateFormat: "MM/dd/yyyy" }).entries[0]!;
        const eu = normalizeToggl(source, "utc", { ...options, DateFormat: "dd/MM/yyyy" }).entries[0]!;
        expect(us.StartTime).not.toBe(eu.StartTime);
    });
    it("rejects DST gaps rather than silently shifting them", () => {
        const parsed = normalizeToggl(csv("2024-03-10", "02:30", "04:00"), "America/New_York", options);
        expect(parsed.errorCount).toBe(1);
        expect(parsed.errors[0]).toContain("Nonexistent");
    });
    it("rejects DST overlaps by default and supports explicit earlier/later choices", () => {
        const source = csv("2024-11-03", "01:30", "02:30");
        expect(normalizeToggl(source, "America/New_York", options).errors[0]).toContain("Ambiguous");
        const earlier = normalizeToggl(source, "America/New_York", { ...options, Overlap: "earlier" }).entries[0]!;
        const later = normalizeToggl(source, "America/New_York", { ...options, Overlap: "later" }).entries[0]!;
        expect(later.StartTime - earlier.StartTime).toBe(3600);
    });
    it("distinguishes repeated-hour occurrences across separate files", () => {
        const source = csv("2024-11-03", "01:30", "01:45");
        const earlier = normalizeToggl(source, "America/New_York", { ...options, Overlap: "earlier" }).entries[0]!;
        const later = normalizeToggl(source, "America/New_York", { ...options, Overlap: "later" }).entries[0]!;
        expect(earlier.Fingerprint).not.toBe(later.Fingerprint);
        expect(later.StartTime - earlier.StartTime).toBe(3600);
        const ordinary = csv("2024-11-04", "01:30", "01:45");
        expect(normalizeToggl(ordinary, "America/New_York", { ...options, Overlap: "earlier" }).entries[0]!.Fingerprint).toBe(normalizeToggl(ordinary, "America/New_York", { ...options, Overlap: "later" }).entries[0]!.Fingerprint);
    });
    it("refuses a row that runs from one occurrence of a repeated hour into the other, by its Duration", () => {
        const source = (duration: string) => `Start date,Start time,End date,End time,Duration\n2024-11-03,01:15,2024-11-03,01:45,${duration}`;
        // 01:15 EDT to 01:45 EST lasts 90 minutes; one choice for both ends makes it 30.
        for (const Overlap of ["earlier", "later"] as const) {
            const crossing = normalizeToggl(source("01:30:00"), "America/New_York", { ...options, Overlap });
            expect(crossing.errors[0]).toMatch(/^Record 2: .*Duration/);
            expect(normalizeToggl(source("00:30:00"), "America/New_York", { ...options, Overlap }).errorCount).toBe(0);
        }
        // Decimal hours, Toggl's Decimal duration format, are read too (#289, REC-1).
        for (const Overlap of ["earlier", "later"] as const) {
            expect(normalizeToggl(source("1.50"), "America/New_York", { ...options, Overlap }).errors[0]).toMatch(/^Record 2: .*Duration/);
            expect(normalizeToggl(source("0.50"), "America/New_York", { ...options, Overlap }).errorCount).toBe(0);
            expect(normalizeToggl(source("0.5"), "America/New_York", { ...options, Overlap }).errorCount).toBe(0);
        }
        // Without a Duration column, the file-wide choice stands.
        expect(normalizeToggl(csv("2024-11-03", "01:15", "01:45"), "America/New_York", { ...options, Overlap: "earlier" }).errorCount).toBe(0);
    });
    it("refuses a repeated-hour row whose Duration it can't read rather than guess the occurrence (#289, REC-1)", () => {
        const source = (duration: string) => `Start date,Start time,End date,End time,Duration\n2024-11-03,01:15,2024-11-03,01:45,${duration}`;
        for (const duration of ["\"1,50\"", "90 min", "30:00", "1:30"]) {
            const result = normalizeToggl(source(duration), "America/New_York", { ...options, Overlap: "earlier" });
            expect(result.entries).toEqual([]);
            expect(result.errors).toEqual([expect.stringMatching(/^Record 2: .*Duration isn't in a format/)]);
        }
        // An empty Duration leaves the file-wide choice standing, as before.
        expect(normalizeToggl(source(""), "America/New_York", { ...options, Overlap: "earlier" }).errorCount).toBe(0);
        // Outside a repeated hour, Duration is not read at all.
        expect(normalizeToggl("Start date,Start time,End date,End time,Duration\n2024-01-15,09:00,2024-01-15,10:00,1h", "utc", options).errorCount).toBe(0);
    });
    it("refuses a NUL character, which PostgreSQL can't store, before the commit", () => {
        expect(() => normalizeToggl(csv("2024-01-15", "09:00", "10:00").replace("09:00", "09:00\u0000"), "utc", options)).toThrow("NUL");
    });
    it("refuses a record wider than the column cap while scanning it", () => {
        expect(() => parseCsv("a,".repeat(256) + "a")).toThrow("more than 256 columns");
        expect(parseCsv("a,".repeat(255) + "a")[0]).toHaveLength(256);
    });
    it("preserves record numbers across ignored blank records and quoted newlines", () => {
        const parsed = normalizeToggl('Description,Start date,Start time,End date,End time\n\n"two\nlines",2024-01-01,09:00,2024-01-01,10:00\n\nBad,2024-01-01,99:00,2024-01-01,10:00', "utc", options);
        expect(parsed.entries[0]!.Row).toBe(3);
        expect(parsed.errors[0]).toContain('Record 5:');
    });
    it("handles non-hour DST transitions", () => {
        expect(normalizeToggl(csv("2024-10-06", "02:15", "03:00"), "Australia/Lord_Howe", options).errors[0]).toContain("Nonexistent");
    });
    it.each(['2024-02-30,09:00,2024-02-30,10:00', '2024-01-01,24:00,2024-01-01,25:00', '2024-01-01,12:00,2024-01-01,11:00'])("refuses invalid intervals %s", row => {
        expect(normalizeToggl('Start date,Start time,End date,End time\n' + row, "utc", options).errorCount).toBe(1);
    });
    it("rejects malformed CSV and headers", () => {
        expect(() => parseCsv('a,b\n"unclosed')).toThrow("unclosed");
        expect(() => parseCsv('a,b\n"closed"junk,b')).toThrow("Malformed");
        expect(() => normalizeToggl("Duration\n01:00", "utc", options)).toThrow("Missing required");
        expect(() => normalizeToggl("Start date,Start date\na,a", "utc", options)).toThrow("duplicate column");
    });
    it("collapses identical rows independently of grouping and preserves different users", () => {
        const source = fixture("toggl-detailed.csv");
        const one = normalizeToggl(source, "utc", options);
        const duplicate = normalizeToggl(source + source.split('\n').slice(1).join('\n'), "utc", { ...options, IncludeClient: true });
        expect(duplicate.duplicates).toBe(2);
        expect(duplicate.entries[0]!.Fingerprint).toBe(one.entries[0]!.Fingerprint);
        expect(duplicate.entries[0]!.Project).toBe('["Acme","Website"]');
        expect(normalizeToggl(source.replaceAll('Alice', 'Bob'), "utc", options).entries[0]!.Fingerprint).not.toBe(one.entries[0]!.Fingerprint);
    });
    it("keeps fingerprints stable across timezone changes and rejects oversized descriptions", () => {
        const source = csv("2024-01-01", "09:00", "10:00");
        expect(normalizeToggl(source, "utc", options).entries[0]!.Fingerprint).toBe(normalizeToggl(source, "America/New_York", options).entries[0]!.Fingerprint);
        const long = 'Description,Start date,Start time,End date,End time\n' + 'x'.repeat(256) + ',2024-01-01,09:00,2024-01-01,10:00';
        expect(normalizeToggl(long, "utc", options).errors[0]).toContain('255-character');
        expect(() => parseCsv('x'.repeat(16 * 1024 * 1024 + 1))).toThrow('16 MiB');
    });
    it("preserves receipt fingerprints and date errors when reusing dates across rows", () => {
        const source = [
            "User,Email,Client,Project,Task,Description,Billable,Start date,Start time,End date,End time,Duration,Tags,Amount ()",
            'Perf User,perf@timehex.test,,Deep Work,,Imported task #0,No,2015-01-05,08:00:00,2015-01-05,08:20:00,00:20:00,"focus, client",',
            "Perf User,,,,,Overnight,No,2015-01-05,23:00,2015-01-06,01:00,,,",
            "Perf User,,,,,Bad date,No,2015-01-06,08:00,2015-02-30,10:00,,,",
            "Perf User,,,,,Bad again,No,2015-02-30,08:00,2015-01-06,10:00,,,",
            "Perf User,,,,,Valid again,No,2015-01-06,08:00,2015-01-06,10:00,,,",
        ].join("\n");
        const result = normalizeToggl(source, "America/New_York", options);
        expect(result.entries.map(entry => entry.Row)).toEqual([2, 3, 6]);
        expect(result.errorCount).toBe(2);
        expect(result.entries[0]!.Fingerprint).toBe("923575790c6fe6c66124ad01f98de82a49b1c708473e81a6a29775b9ac83257a");
        expect(result.entries[1]!.EndTime - result.entries[1]!.StartTime).toBe(7200);
    });
    it("yields to the event loop while normalizing a large file, with the same result", async () => {
        const source = 'Description,Start date,Start time,End date,End time\n' + Array.from({ length: 3000 }, (_, i) => `${i},2024-01-01,09:00,2024-01-01,10:00`).join('\n');
        // A check scheduled before it starts runs before it finishes.
        let ran = false;
        setImmediate(() => { ran = true; });
        const yielded = await normalizeTogglYielding(source, "utc", options);
        expect(ran).toBe(true);
        expect(yielded).toEqual(normalizeToggl(source, "utc", options));
    });
    it("parses 30,000 rows without dropping any", () => {
        const rows = Array.from({ length: 30000 }, (_, i) => `${i},2024-01-01,09:00,2024-01-01,10:00`).join('\n');
        const parsed = normalizeToggl('Description,Start date,Start time,End date,End time\n' + rows, "utc", options);
        expect(parsed.entries).toHaveLength(30000);
    }, 30000);
});

describe("import mapping planner", () => {
    it("requires complete, unique mappings and verifies ownership", () => {
        expect(() => planTargets(['a'], [], [])).toThrow("Map every");
        expect(() => planTargets(['a'], [{ Source: 'a', ExistingId: 123 }], [])).toThrow("another account");
        expect(() => planTargets(['a', 'b'], [{ Source: 'a', ExistingId: 1 }, { Source: 'a', ExistingId: 1 }], [{ id: 1, code: 'ABC' }])).toThrow("repeated");
    });
    it("doesn't refuse a duplicate-only source whose matched item has gone, since it writes nothing", () => {
        expect(planTargets(['a'], [{ Source: 'a', ExistingId: 123 }], [], new Set())).toEqual([{ Source: 'a', ExistingId: 123 }]);
        expect(() => planTargets(['a'], [{ Source: 'a', ExistingId: 1.5 }], [], new Set())).toThrow("Invalid mapping");
    });
    it("normalizes new identities, rejects duplicate codes and accepts many-to-one existing mappings", () => {
        const Create = { name: ' Work ', code: 'wrk', color: '#3366cc' };
        expect(planTargets(['a'], [{ Source: 'a', Create }], [])[0]!.Create?.name).toBe('Work');
        expect(() => planTargets(['a'], [{ Source: 'a', Create }], [{ id: 1, code: 'WRK' }])).toThrow("already used");
        expect(() => planTargets(['a'], [{ Source: 'a', Create: { ...Create, code: 'too long' } }], [])).toThrow("Code");
        expect(planTargets(['a','b'], ['a','b'].map(Source => ({ Source, ExistingId: 1 })), [{ id: 1, code: 'WRK' }])).toHaveLength(2);
    });
    it("discovers source catalogs", () => {
        const parsed = normalizeToggl(fixture('toggl-detailed.csv'), 'utc', options);
        expect(sourcesFor(parsed.entries).Tags).toEqual(['deep work', 'planning', 'review']);
    });
});
