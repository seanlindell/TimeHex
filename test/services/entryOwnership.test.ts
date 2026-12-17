import { describe, it, expect } from "vitest";
import { entryFillTypeOf, firstOwnedDate, ownedEntries, ownedPart, ownedRunningFlow, ownedSeconds, runningFlowEntry, type EntryFillType } from "~~/app/utils/server/services/entryOwnership";
import { TimezoneTimeline } from "~~/app/utils/server/services/timezoneTimeline";

/**
 * The one rule for which day owns an entry ("Entry Day Ownership"). Ranges
 * are `[start, end)`; these use small numbers, so day N is `[100N, 100N+100)`.
 */
const day = (n: number) => ({ start: n * 100, end: n * 100 + 100 });
const entry = (start_time: number, end_time: number) => ({ id: 1, start_time, end_time });
const modes: EntryFillType[] = ["end_time", "start_time", "split_time"];

describe("entryOwnership", () => {
	it("defaults to end_time when the account has no settings row", () => {
		expect(entryFillTypeOf(null)).toBe("end_time");
		expect(entryFillTypeOf({ entry_fill_type: "split_time" })).toBe("split_time");
	});

	it("files an entry crossing midnight by its end, its start, or split between the days", () => {
		const crossing = entry(180, 240); // 20 seconds on day 1, 40 on day 2

		expect([ownedSeconds(crossing, day(1), "end_time"), ownedSeconds(crossing, day(2), "end_time")]).toEqual([0, 60]);
		expect([ownedSeconds(crossing, day(1), "start_time"), ownedSeconds(crossing, day(2), "start_time")]).toEqual([60, 0]);
		expect([ownedSeconds(crossing, day(1), "split_time"), ownedSeconds(crossing, day(2), "split_time")]).toEqual([20, 40]);
	});

	it("gives an entry ending exactly at midnight to the closing day, and one starting there to the new day", () => {
		expect(ownedPart(entry(150, 200), day(1), "end_time")).not.toBeNull();
		expect(ownedPart(entry(150, 200), day(2), "end_time")).toBeNull();
		expect(ownedPart(entry(200, 250), day(2), "start_time")).not.toBeNull();
		expect(ownedPart(entry(200, 250), day(1), "start_time")).toBeNull();
		expect(ownedPart(entry(150, 200), day(2), "split_time")).toBeNull();
		expect(ownedPart(entry(200, 250), day(1), "split_time")).toBeNull();
	});

	it("clamps only under split_time, returning the same object when nothing is cut", () => {
		const inside = entry(120, 150);
		expect(ownedPart(inside, day(1), "split_time")).toBe(inside);
		expect(ownedPart(entry(50, 250), day(1), "split_time")).toEqual({ id: 1, start_time: 100, end_time: 200 });
		expect(ownedPart(entry(180, 240), day(2), "end_time")).toEqual(entry(180, 240));
	});

	it.each(modes)("counts every second of every entry exactly once across consecutive days (%s)", (mode) => {
		// Entries starting and ending on and between boundaries, one spanning three days.
		const entries = [entry(100, 200), entry(150, 250), entry(199, 201), entry(200, 300), entry(120, 480), entry(305, 306)];
		const length = (e: { start_time: number; end_time: number }) => e.end_time - e.start_time;
		const days = [0, 1, 2, 3, 4, 5].map(day);

		for (const e of entries) {
			const owners = days.filter((range) => ownedPart(e, range, mode) != null);
			const total = days.reduce((sum, range) => sum + ownedSeconds(e, range, mode), 0);
			expect(total).toBe(length(e));
			if (mode !== "split_time") expect(owners).toHaveLength(1);
		}
		const allOwned = days.flatMap((range) => ownedEntries(entries, range, mode));
		expect(allOwned.reduce((sum, e) => sum + length(e), 0)).toBe(entries.reduce((sum, e) => sum + length(e), 0));
	});

	describe("the running timer (#290)", () => {
		const flow = (start_time: number) => ({ time_bucket_id: 3, start_time });

		it("is the entry it would become if stopped now, or nothing before it has started", () => {
			expect(runningFlowEntry(flow(150), 180)).toEqual({ time_bucket_id: 3, start_time: 150, end_time: 180 });
			expect(runningFlowEntry(flow(180), 180)).toBeNull();
			expect(runningFlowEntry(flow(190), 180)).toBeNull();
			expect(runningFlowEntry(null, 180)).toBeNull();
		});

		it("counts in the open day as that entry would once banked, under each setting", () => {
			// Started at 180, 20 seconds before midnight; now is 240, on day 2.
			expect(ownedRunningFlow(flow(180), day(2), "end_time", 240)).toEqual({ time_bucket_id: 3, start_time: 180, end_time: 240 });
			expect(ownedRunningFlow(flow(180), day(2), "start_time", 240)).toBeNull();
			expect(ownedRunningFlow(flow(180), day(2), "split_time", 240)).toEqual({ time_bucket_id: 3, start_time: 200, end_time: 240 });
		});

		it.each(modes)("counts in no closed day, so a cached score never includes it (%s)", (mode) => {
			// Day 1 closed at 200; under start_time and split_time it would own some of the entry once banked.
			expect(ownedRunningFlow(flow(180), day(1), mode, 240)).toBeNull();
			// A day that has not begun either.
			expect(ownedRunningFlow(flow(180), day(3), mode, 240)).toBeNull();
		});
	});

	describe("firstOwnedDate", () => {
		const timeline = new TimezoneTimeline([], "UTC");
		const at = (iso: string) => Date.parse(`${iso}Z`) / 1000;

		it("is the day the first entry ends under end_time, and the day it starts otherwise", () => {
			const first = { start: at("2024-04-08T23:00:00"), end: at("2024-04-09T01:00:00") };

			expect(firstOwnedDate(timeline, first, "end_time")).toBe("2024-04-09");
			expect(firstOwnedDate(timeline, first, "start_time")).toBe("2024-04-08");
			expect(firstOwnedDate(timeline, first, "split_time")).toBe("2024-04-08");
		});

		it("follows the midnight rule at a boundary", () => {
			const midnight = at("2024-04-09T00:00:00");

			expect(firstOwnedDate(timeline, { start: midnight - 60, end: midnight }, "end_time")).toBe("2024-04-08");
			expect(firstOwnedDate(timeline, { start: midnight, end: midnight + 60 }, "start_time")).toBe("2024-04-09");
		});
	});
});

describe("the long-entry partial index", () => {
	// The repository bounds range reads with LONG_ENTRY_SECONDS and finds
	// longer entries in a partial index whose predicate spells the same number.
	// PostgreSQL proves a partial index usable only against that constant, so
	// the two must not drift apart.
	it("uses the same threshold in the schema, the migration and the queries", async () => {
		const { readFile } = await import("node:fs/promises");
		const { LONG_ENTRY_SECONDS } = await import("~~/shared/db/schema");
		const predicate = `> ${LONG_ENTRY_SECONDS}`;

		expect(await readFile("shared/db/schema.ts", "utf8")).toContain(`\${table.start_time} ${predicate}\``);
		expect(await readFile("drizzle/0031_entry_ownership.sql", "utf8")).toContain(`"time_entries"."start_time" ${predicate};`);
	});
});
