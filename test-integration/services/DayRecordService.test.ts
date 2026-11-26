import { describe, it, expect, beforeEach } from "vitest";
import { DateTime } from "luxon";
import { sql } from "drizzle-orm";
import { countRows, query } from "../helpers/database";
import { resolve } from "../helpers/container";
import { createBucket, createDayRecord, createEntry, createGoal, createUser, type TestUser } from "../helpers/factories";

/**
 * The day-record cache, which is a derived table rather than a source of truth.
 *
 * `day_records` and `day_record_goal_instances` hold a percentage the app
 * recomputes whenever it is *missing*, and the strength of "missing" is the
 * whole subject here: a cached `0.00` reads back as the number zero, which is
 * not null, so it is served rather than recalculated. That distinction lives
 * entirely in what PostgreSQL stores and returns.
 */

const ZONE = "America/New_York";
/** 17:13 on 2023-11-14 in New York — comfortably in the past, so it is cacheable. */
const ENTRY_END = 1_700_000_000;
const ENTRY_START = ENTRY_END - 3600;
const ENTRY_DATE = "2023-11-14";

function day(isoDate: string): DateTime {
	return DateTime.fromISO(isoDate, { zone: ZONE });
}

describe("DayRecordService", () => {
	const dayRecordService = resolve("dayRecordService");

	let user: TestUser;
	let bucketId: number;
	let goalId: number;

	beforeEach(async () => {
		user = await createUser({ timezone: ZONE });
		bucketId = await createBucket(user.id);
		goalId = await createGoal(user.id, { bucketIds: [bucketId], ranges: [{ minimum: 3600, maximum: null }] });
		await createEntry(user.id, { bucketId, startTime: ENTRY_START, endTime: ENTRY_END });
	});

	/** The cached row for a date, straight out of the table. */
	async function cachedRow(isoDate: string) {
		const rows = await query<{ id: number; cached_percentage: string }>(
			sql`SELECT id, cached_percentage FROM day_records WHERE user_id = ${user.id} AND date = ${isoDate}`,
		);

		return rows[0] ?? null;
	}

	it("computes a past day and writes the cache row and its goal instances", async () => {
		const record = await dayRecordService.getDayRecord(user.id, day(ENTRY_DATE));

		expect(record.totalPercentage).toBeGreaterThan(0);
		expect(record.goalStatuses.map((status) => status.goalId)).toEqual([goalId]);
		expect(record.goalStatuses[0]!.duration).toBe(3600);

		const cached = await cachedRow(ENTRY_DATE);

		expect(cached).not.toBeNull();
		// `numeric` comes back as a string; the service converts it on the way
		// out, which is why the view model can promise a number.
		expect(Number(cached!.cached_percentage)).toBeCloseTo(record.totalPercentage!, 2);
		expect(
			await countRows(sql`SELECT COUNT(*) AS count FROM day_record_goal_instances WHERE day_record_id = ${cached!.id}`),
		).toBe(1);
	});

	it("serves the second read from the cache rather than recomputing", async () => {
		await dayRecordService.getDayRecord(user.id, day(ENTRY_DATE));

		// Doctored to a value the calculation would never produce, so the next
		// read tells us unambiguously where its number came from.
		await query(sql`UPDATE day_records SET cached_percentage = '12.34' WHERE user_id = ${user.id} AND date = ${ENTRY_DATE}`);

		const second = await dayRecordService.getDayRecord(user.id, day(ENTRY_DATE));

		expect(second.totalPercentage).toBeCloseTo(12.34, 2);
	});

	it("recomputes and rewrites the row when asked to force an update", async () => {
		await dayRecordService.getDayRecord(user.id, day(ENTRY_DATE));
		await query(sql`UPDATE day_records SET cached_percentage = '12.34' WHERE user_id = ${user.id} AND date = ${ENTRY_DATE}`);

		const forced = await dayRecordService.getDayRecord(user.id, day(ENTRY_DATE), true);

		expect(forced.totalPercentage).not.toBeCloseTo(12.34, 2);
		expect(Number((await cachedRow(ENTRY_DATE))!.cached_percentage)).toBeCloseTo(forced.totalPercentage!, 2);
		// Rewritten rather than added to: the old instances are deleted first.
		expect(
			await countRows(
				sql`SELECT COUNT(*) AS count FROM day_record_goal_instances WHERE day_record_id IN (SELECT id FROM day_records WHERE user_id = ${user.id})`,
			),
		).toBe(1);
	});

	// The range delete the cache uses for an interval longer than an entry may
	// last (a years-long legacy entry): one statement, inclusive bounds, goal
	// instances with their rows, and nobody else's cache.
	it("drops the cached days in a range, with their goal instances, and recomputes them when read", async () => {
		const other = await createUser({ timezone: ZONE });
		await createDayRecord(user.id, { date: "2023-11-12", goalId });
		await createDayRecord(user.id, { date: "2023-11-13", goalId });
		await createDayRecord(user.id, { date: "2023-11-14", goalId, percentage: "12.34" });
		await createDayRecord(user.id, { date: "2023-11-15", goalId });
		await createDayRecord(other.id, { date: "2023-11-13", goalId: await createGoal(other.id, { bucketIds: [await createBucket(other.id)] }) });

		await resolve("dayRecordRepository").deleteDayRecordsBetween(user.id, "2023-11-13", "2023-11-14");

		const dates = await query<{ date: string }>(
			sql`SELECT to_char(date, 'YYYY-MM-DD') AS date FROM day_records WHERE user_id = ${user.id} ORDER BY date`,
		);
		expect(dates.map((row) => row.date)).toEqual(["2023-11-12", "2023-11-15"]);
		expect(await countRows(sql`SELECT COUNT(*) AS count FROM day_records WHERE user_id = ${other.id}`)).toBe(1);
		expect(
			await countRows(sql`SELECT COUNT(*) AS count FROM day_record_goal_instances WHERE day_record_id NOT IN (SELECT id FROM day_records)`),
		).toBe(0);
		expect(
			await countRows(
				sql`SELECT COUNT(*) AS count FROM day_record_goal_instances WHERE day_record_id IN (SELECT id FROM day_records WHERE user_id = ${user.id})`,
			),
		).toBe(2);

		// Missing, so recomputed from the entry rather than the doctored 12.34.
		const record = await dayRecordService.getDayRecord(user.id, day(ENTRY_DATE));
		expect(record.totalPercentage).not.toBeCloseTo(12.34, 2);
		expect(await cachedRow(ENTRY_DATE)).not.toBeNull();
	});

	it("serves a cached zero from the cache, because zero is not missing", async () => {
		// The caveat in CLAUDE.md, as an assertion. Opening a report before any
		// entries exist writes 0% rows for the days on screen, and those rows
		// then stand in for the real number even once the entries arrive — which
		// is why the seed script deletes the cache instead of assuming it is
		// empty.
		await dayRecordService.getDayRecord(user.id, day(ENTRY_DATE));
		await query(sql`UPDATE day_records SET cached_percentage = '0.00' WHERE user_id = ${user.id} AND date = ${ENTRY_DATE}`);

		const stale = await dayRecordService.getDayRecord(user.id, day(ENTRY_DATE));

		expect(stale.totalPercentage).toBe(0);
	});

	it("reports nothing for a future day, and clears any cache row it finds there", async () => {
		const future = DateTime.now().setZone(ZONE).plus({ days: 3 });
		const futureDate = future.toISODate()!;

		// A row that should not be there, of the kind an earlier bug or a
		// timezone change can leave behind.
		await query(
			sql`INSERT INTO day_records (user_id, date, cached_percentage, last_updated) VALUES (${user.id}, ${futureDate}, '80.00', ${futureDate})`,
		);

		const record = await dayRecordService.getDayRecord(user.id, future);

		expect(record.totalPercentage).toBeNull();
		expect(record.goalStatuses).toEqual([]);
		expect(await cachedRow(futureDate)).toBeNull();
	});

	it("reports nothing for a day before the account's first entry", async () => {
		// The account has no history to report on before its first entry, so the
		// day is left blank rather than scored as a 0% miss on goals that did
		// not yet apply to anything.
		const before = day("2023-11-10");

		const record = await dayRecordService.getDayRecord(user.id, before);

		expect(record.totalPercentage).toBeNull();
		expect(await cachedRow("2023-11-10")).toBeNull();
	});

	it("does not cache today, whose number is still moving", async () => {
		const today = DateTime.now().setZone(ZONE);

		const record = await dayRecordService.getDayRecord(user.id, today);

		expect(record.totalPercentage).not.toBeNull();
		expect(await cachedRow(today.toISODate()!)).toBeNull();
	});

	it("walks a date range, caching each past day exactly once", async () => {
		const records = await dayRecordService.getDayRecordsForRange(user.id, "2023-11-13", "2023-11-16");

		expect(records).toHaveLength(4);
		// The 13th is before the first entry, so it stays blank; the rest are
		// real past days and get cached.
		expect(records[0]!.totalPercentage).toBeNull();

		const cachedDates = await query<{ date: string }>(
			sql`SELECT date FROM day_records WHERE user_id = ${user.id} ORDER BY date`,
		);

		expect(cachedDates.map((row) => row.date)).toEqual(["2023-11-14", "2023-11-15", "2023-11-16"]);
	});

	it("keeps one account's cache out of another's", async () => {
		const stranger = await createUser({ timezone: ZONE });
		const strangerBucket = await createBucket(stranger.id);
		await createEntry(stranger.id, { bucketId: strangerBucket, startTime: ENTRY_START, endTime: ENTRY_END });

		await dayRecordService.getDayRecord(user.id, day(ENTRY_DATE));
		await dayRecordService.getDayRecord(stranger.id, day(ENTRY_DATE));

		expect(await countRows(sql`SELECT COUNT(*) AS count FROM day_records WHERE user_id = ${user.id}`)).toBe(1);
		expect(await countRows(sql`SELECT COUNT(*) AS count FROM day_records WHERE user_id = ${stranger.id}`)).toBe(1);
	});
});
