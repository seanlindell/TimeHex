import { readFile } from "node:fs/promises";
import { afterEach, describe, it, expect, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import { db, getDb } from "~~/shared/db";
import { settings, timeEntries } from "~~/shared/db/schema";
import { DateTime } from "luxon";
import { resolve } from "../helpers/container";
import { createBucket, createDayRecord, createEntry, createGoal, createUser } from "../helpers/factories";
import { query } from "../helpers/database";

/**
 * The account's "Entry Day Ownership" setting (`settings.entry_fill_type`,
 * the settings page's "The day the entry starts during" / "Split the entry
 * across the days") is meant to decide which day an entry that crosses
 * midnight counts towards. `ImportService` says so in as many words
 * ("Reporting applies entry_fill_type").
 *
 * Bug hunt 2026-11-30 (TST-1): only `EntryService.getTodayEntries` reads it.
 * The day's goal percentage (`PercentageService.calculateDayPercentageFromRange`,
 * behind `DayRecordService` and the month calendar) and the bucket totals
 * report (`ReportService.getBucketTotals`) always attribute by end time, so
 * an account set to "start" or "split" sees a 22:00-02:00 entry under the
 * wrong day everywhere except the today list.
 *
 * These tests state the expected behaviour and fail on the base commit.
 */

const ZONE = "America/New_York";
/** 22:00 on Tuesday 2023-11-14 to 02:00 on Wednesday 2023-11-15, New York. */
const START = DateTime.fromISO("2023-11-14T22:00:00", { zone: ZONE }).toSeconds();
const END = DateTime.fromISO("2023-11-15T02:00:00", { zone: ZONE }).toSeconds();
const HOUR = 3600;

async function setUp(entryFillType: "end_time" | "start_time" | "split_time") {
	const user = await createUser({ timezone: ZONE, entryFillType });
	const bucketId = await createBucket(user.id);
	await createGoal(user.id, { bucketIds: [bucketId], ranges: [{ minimum: 4 * HOUR, maximum: null }] });
	await createEntry(user.id, { bucketId, startTime: START, endTime: END });
	// An earlier entry in a bucket no goal counts, so neither day under test
	// is "before the account's first entry" (which reports no record at all).
	const otherBucket = await createBucket(user.id);
	await createEntry(user.id, { bucketId: otherBucket, startTime: START - 7 * 24 * HOUR, endTime: START - 7 * 24 * HOUR + 60 });
	return { user, bucketId };
}

function day(iso: string) {
	return DateTime.fromISO(iso, { zone: ZONE });
}

describe("entry day ownership in reports (TST-1)", () => {
	const dayRecordService = resolve("dayRecordService");
	const reportService = resolve("reportService");

	it("end_time (control): the whole entry counts on the day it ends", async () => {
		const { user } = await setUp("end_time");

		expect((await dayRecordService.getDayRecord(user.id, day("2023-11-14"))).goalStatuses[0]?.duration).toBe(0);
		expect((await dayRecordService.getDayRecord(user.id, day("2023-11-15"))).goalStatuses[0]?.duration).toBe(4 * HOUR);
	});

	it("start_time: the goal duration of the start day includes the whole entry", async () => {
		const { user } = await setUp("start_time");

		const startDay = await dayRecordService.getDayRecord(user.id, day("2023-11-14"));
		const endDay = await dayRecordService.getDayRecord(user.id, day("2023-11-15"));

		expect(startDay.goalStatuses[0]?.duration).toBe(4 * HOUR);
		expect(endDay.goalStatuses[0]?.duration).toBe(0);
	});

	it("split_time: each day's goal duration holds only its own part of the entry", async () => {
		const { user } = await setUp("split_time");

		const startDay = await dayRecordService.getDayRecord(user.id, day("2023-11-14"));
		const endDay = await dayRecordService.getDayRecord(user.id, day("2023-11-15"));

		expect(startDay.goalStatuses[0]?.duration).toBe(2 * HOUR);
		expect(endDay.goalStatuses[0]?.duration).toBe(2 * HOUR);
	});

	it("start_time: the bucket totals report files the entry under the day it started", async () => {
		const { user, bucketId } = await setUp("start_time");

		const startDay = await reportService.getBucketTotals(user.id, "2023-11-14", "2023-11-14");

		expect(startDay.find((total) => total.TimeBucketId === bucketId)?.TotalDuration).toBe(4 * HOUR);
	});

	it("split_time: the bucket totals report gives each day its own part", async () => {
		const { user, bucketId } = await setUp("split_time");

		const startDay = await reportService.getBucketTotals(user.id, "2023-11-14", "2023-11-14");
		const endDay = await reportService.getBucketTotals(user.id, "2023-11-15", "2023-11-15");

		expect(Number(startDay.find((total) => total.TimeBucketId === bucketId)?.TotalDuration ?? 0)).toBe(2 * HOUR);
		expect(Number(endDay.find((total) => total.TimeBucketId === bucketId)?.TotalDuration ?? 0)).toBe(2 * HOUR);
	});
});

/**
 * COR-1 (explore-correctness): the account's very first entry crosses
 * midnight, so the first reportable day must follow the setting too, and the
 * day composite's entry list carries each day's share.
 */
describe("entry day ownership for the account's first entry (COR-1)", () => {
	const DAY = "2024-04-08";
	const NEXT = "2024-04-09";
	const at = (iso: string) => DateTime.fromISO(iso, { zone: ZONE }).toSeconds();

	it.each([
		["start_time", 2 * HOUR, 0],
		["split_time", HOUR, HOUR],
	] as const)("COR-1: %s attributes the first cross-midnight entry to the days that own it", async (entryFillType, onFirst, onSecond) => {
		const user = await createUser({ entryFillType });
		const bucketId = await createBucket(user.id);
		const goalId = await createGoal(user.id, { bucketIds: [bucketId] });
		await createEntry(user.id, { bucketId, startTime: at(`${DAY}T23:00`), endTime: at(`${NEXT}T01:00`) });

		for (const [date, duration] of [[DAY, onFirst], [NEXT, onSecond]] as const) {
			const totals = await resolve("reportService").getBucketTotals(user.id, date, date);
			const record = await resolve("dayRecordService").getDayRecord(user.id, DateTime.fromISO(date, { zone: ZONE }));
			const composite = await resolve("compositeService").getDayComposite(user.id, date);
			expect.soft(totals.find((total) => total.TimeBucketId === bucketId)?.TotalDuration ?? 0).toBe(duration);
			expect.soft(record.goalStatuses.find((goal) => goal.goalId === goalId)?.duration).toBe(duration);
			// The day's share is in the owned_* times; start_time/end_time stay the stored ones.
			expect.soft(composite.entries.reduce((sum, entry) => sum + entry.owned_end_time - entry.owned_start_time, 0)).toBe(duration);
		}
	});
});

/** DAT-1 (explore-data): the same rule through the month calendar's range read and the composite. */
describe("DAT-1: entry_fill_type is ignored by reports and percentages", () => {
	const zone = "America/New_York";
	const priorStart = DateTime.fromISO("2024-06-09T10:00:00", { zone }).toSeconds();
	const priorEnd = DateTime.fromISO("2024-06-09T11:00:00", { zone }).toSeconds();
	const start = DateTime.fromISO("2024-06-10T23:00:00", { zone }).toSeconds();
	const end = DateTime.fromISO("2024-06-11T01:00:00", { zone }).toSeconds(); // 2h overnight

	it("attributes overnight entry to its start day when entry_fill_type is start_time", async () => {
		const user = await createUser({ timezone: zone, entryFillType: "start_time" });
		const bucketId = await createBucket(user.id);
		await createGoal(user.id, { bucketIds: [bucketId], periodStart: priorStart - 86_400 });
		// Seed an earlier day so June 10 is past firstReportableDay.
		await createEntry(user.id, { bucketId, startTime: priorStart, endTime: priorEnd });
		await createEntry(user.id, { bucketId, startTime: start, endTime: end });

		const records = await resolve("dayRecordService").getDayRecordsForRange(user.id, "2024-06-10", "2024-06-11");
		const day1Composite = await resolve("compositeService").getDayComposite(user.id, "2024-06-10");
		const day1Totals = await resolve("reportService").getBucketTotals(user.id, "2024-06-10", "2024-06-10");

		expect(records[0]!.goalStatuses[0]!.duration).toBe(7200);
		expect(records[1]!.goalStatuses[0]!.duration).toBe(0);
		expect(day1Composite.entries).toHaveLength(1);
		expect(day1Totals[0]?.TotalDuration).toBe(7200);
	});

	it("splits an overnight entry across both days when entry_fill_type is split_time", async () => {
		const user = await createUser({ timezone: zone, entryFillType: "split_time" });
		const bucketId = await createBucket(user.id);
		await createGoal(user.id, { bucketIds: [bucketId], periodStart: priorStart - 86_400 });
		await createEntry(user.id, { bucketId, startTime: priorStart, endTime: priorEnd });
		await createEntry(user.id, { bucketId, startTime: start, endTime: end });

		const records = await resolve("dayRecordService").getDayRecordsForRange(user.id, "2024-06-10", "2024-06-11");
		const day1Totals = await resolve("reportService").getBucketTotals(user.id, "2024-06-10", "2024-06-10");
		const day2Totals = await resolve("reportService").getBucketTotals(user.id, "2024-06-11", "2024-06-11");

		expect(records[0]!.goalStatuses[0]!.duration).toBe(3600);
		expect(records[1]!.goalStatuses[0]!.duration).toBe(3600);
		expect(day1Totals[0]?.TotalDuration).toBe(3600);
		expect(day2Totals[0]?.TotalDuration).toBe(3600);
	});
});

/**
 * Review pass 1, finding 2: the bucket totals sum the entries inside the
 * range in one statement and add the ones crossing its edges in another. An
 * edit committing between the two must not count the entry twice.
 */
describe("bucket totals read one snapshot", () => {
	afterEach(() => vi.restoreAllMocks());

	it("does not count an entry twice when an edit moves it across the range's edge between the two reads", async () => {
		const user = await createUser({ timezone: ZONE, entryFillType: "split_time" });
		const bucketId = await createBucket(user.id);
		const at = (iso: string) => DateTime.fromISO(iso, { zone: ZONE }).toSeconds();
		// 10:00-11:00 on the 14th, which the edit stretches to 01:00 on the 15th.
		const entryId = await createEntry(user.id, { bucketId, startTime: at("2023-11-14T10:00"), endTime: at("2023-11-14T11:00") });

		const repository = resolve("entryRepository");
		const sumInside = repository.getBucketTotalsWithinRange.bind(repository);
		vi.spyOn(repository, "getBucketTotalsWithinRange").mockImplementationOnce(async (...args) => {
			const totals = await sumInside(...args);
			// Another request's edit, on its own connection, committed now.
			await db.update(timeEntries).set({ end_time: at("2023-11-15T01:00") }).where(eq(timeEntries.id, entryId));
			return totals;
		});

		const totals = await resolve("reportService").getBucketTotals(user.id, "2023-11-14", "2023-11-14");

		// The state before the edit: one hour, not that hour plus the edited 14.
		expect(totals.find((total) => total.TimeBucketId === bucketId)?.TotalDuration).toBe(HOUR);
	});
});

/**
 * Review pass 2, finding 2: the day composite reads the setting and the
 * entries for its entry list, and the scorer reads them again. A settings
 * save committing between the two must not answer one day under two rules.
 */
describe("the day composite reads one snapshot", () => {
	afterEach(() => vi.restoreAllMocks());

	it("lists and scores the day under the same setting when it changes mid-request", async () => {
		const { user } = await setUp("start_time");
		const repository = resolve("entryRepository");
		const readOverlap = repository.getEntriesWithBucketOverlappingRange.bind(repository);
		vi.spyOn(repository, "getEntriesWithBucketOverlappingRange").mockImplementationOnce(async (...args) => {
			const entries = await readOverlap(...args);
			// Another request's settings save, on its own connection.
			await db.update(settings).set({ entry_fill_type: "split_time" }).where(eq(settings.user_id, user.id));
			return entries;
		});

		const composite = await resolve("compositeService").getDayComposite(user.id, "2023-11-15");

		// start_time throughout: the 22:00-02:00 entry belongs to the 14th, so
		// the 15th lists none of it and scores none of it.
		expect(composite.entries).toEqual([]);
		expect(composite.goalStatuses[0]?.duration).toBe(0);
	});
});

/**
 * Review pass 1, finding 1: day records cached by an earlier release scored
 * every entry by its end, whatever the setting. Migration 0031 drops those of
 * accounts on start_time or split_time, which then rebuild under the setting.
 */
describe("migration 0031", () => {
	it("drops start/split accounts' cached days so they rebuild under the setting, and keeps end_time accounts' days", async () => {
		const { user } = await setUp("start_time");
		const control = await createUser({ timezone: ZONE, entryFillType: "end_time" });
		// What the old scorer cached for the start-time account: 0 on the 14th.
		const goalId = (await query<{ id: number }>(sql`SELECT id FROM time_goals WHERE user_id = ${user.id}`))[0]!.id;
		await createDayRecord(user.id, { date: "2023-11-14", percentage: "0.00", goalId, duration: 0 });
		await createDayRecord(control.id, { date: "2023-11-14", percentage: "42.00" });
		expect((await resolve("dayRecordService").getDayRecord(user.id, day("2023-11-14"))).goalStatuses[0]?.duration).toBe(0);

		const migration = await readFile("drizzle/0031_entry_ownership.sql", "utf8");
		// Only the data statements: the index already exists. Rolled back, so
		// no other test's cache is touched.
		const dataStatements = migration.split("--> statement-breakpoint").slice(1);
		await expect(resolve("transactionManager").run(async () => {
			for (const statement of dataStatements) await getDb().execute(sql.raw(statement));
			expect(await query(sql`SELECT id FROM day_records WHERE user_id = ${user.id}`)).toEqual([]);
			expect(await query(sql`SELECT id FROM day_records WHERE user_id = ${control.id}`)).toHaveLength(1);
			const rebuilt = await resolve("dayRecordService").getDayRecord(user.id, day("2023-11-14"));
			expect(rebuilt.goalStatuses[0]?.duration).toBe(4 * HOUR);
			throw new Error("rollback migration exercise");
		})).rejects.toThrow("rollback migration exercise");
	});
});
