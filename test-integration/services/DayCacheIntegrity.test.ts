import { describe, it, expect, afterEach, vi } from "vitest";
import { DateTime } from "luxon";
import { sql } from "drizzle-orm";
import { countRows, query } from "../helpers/database";
import { resolve } from "../helpers/container";
import {
	createBucket,
	createEntry,
	createFlow,
	createGoal,
	createUser,
} from "../helpers/factories";

/**
 * Regression cases originally established by the correctness exploration.
 */

const NY = "America/New_York";
const HOUR = 3600;

function at(isoDate: string, time: string, zone = NY): number {
	return Math.floor(DateTime.fromISO(`${isoDate}T${time}`, { zone }).toSeconds());
}

async function cachedPercentage(userId: number, isoDate: string): Promise<string | null> {
	const rows = await query<{ cached_percentage: string }>(
		sql`SELECT cached_percentage FROM day_records WHERE user_id = ${userId} AND date = ${isoDate}`,
	);
	return rows[0]?.cached_percentage ?? null;
}

describe("day-record cache invalidation", () => {
	const dayRecordService = resolve("dayRecordService");
	const entryService = resolve("entryService");

	it("loads mixed cached and missing dates in calendar order without per-day cache reads", async () => {
		const user = await createUser({ timezone: NY });
		const bucketId = await createBucket(user.id);
		await createGoal(user.id, { bucketIds: [bucketId], ranges: [{ minimum: HOUR, maximum: null }] });
		for (const date of ["2024-03-05", "2024-03-07"]) {
			await createEntry(user.id, { bucketId, startTime: at(date, "09:00"), endTime: at(date, "10:00") });
		}
		const read = () => dayRecordService.getDayRecordsForRange(user.id, "2024-03-05", "2024-03-08");
		const cold = await read();
		const repo = resolve("dayRecordRepository");
		await repo.invalidateCache(user.id, ["2024-03-06"]);
		const single = vi.spyOn(repo, "getDayRecordByDate");
		const parents = vi.spyOn(repo, "getDayRecordsByDates");
		const children = vi.spyOn(repo, "getGoalInstancesForRecords");
		try {
			const mixed = await read();
			expect(mixed[1]).toEqual(cold[1]);
			const warm = await read();
			expect(warm.map(record => record.totalPercentage)).toEqual([100, 0, 100, 0]);
			expect(warm.map(record => record.goalStatuses[0]?.duration)).toEqual([HOUR, 0, HOUR, 0]);
			expect(mixed[0]).toEqual(warm[0]);
			expect(single).not.toHaveBeenCalled();
			expect(parents).toHaveBeenCalledTimes(2);
			expect(children).toHaveBeenCalledTimes(2);
		} finally {
			single.mockRestore();
			parents.mockRestore();
			children.mockRestore();
		}
	});

	it("keeps historical cache rows when a settings save is refused", async () => {
		const user = await createUser({ timezone: NY });
		const bucketId = await createBucket(user.id);
		await createGoal(user.id, { bucketIds: [bucketId], ranges: [{ minimum: HOUR, maximum: null }] });
		await createEntry(user.id, { bucketId, startTime: at("2024-03-05", "09:00"), endTime: at("2024-03-05", "10:00") });
		await dayRecordService.getDayRecordsForRange(user.id, "2024-03-05", "2024-03-05");
		expect(await cachedPercentage(user.id, "2024-03-05")).toBe("100.00");

		const refused = await resolve("settingsService").updateUserSettings(
			{ id: user.id, username: user.username, email: user.email, emailVerified: true },
			{ email: "", timeZoneId: user.timezoneId, entryFillType: "end_time", percentageCalculationType: "weight_per_goal" },
			{ VerifiedPasswordHash: null, BrowserSignedInAt: null },
		);

		expect(refused).toMatchObject({ Success: false, Message: "Email is required" });
		expect(await cachedPercentage(user.id, "2024-03-05")).toBe("100.00");
	});

	it("PERF-5: rejected or non-scoring writes do not wipe historical day_records cache", async () => {
		const user = await createUser({ timezone: NY });
		const settingsService = resolve("settingsService");
		const goalService = resolve("goalService");
		const bucketService = resolve("bucketService");
		const bucketId = await createBucket(user.id);
		await createEntry(user.id, { bucketId, startTime: at("2025-10-15", "09:00"), endTime: at("2025-10-15", "10:00") });
		await dayRecordService.getDayRecord(user.id, DateTime.fromISO("2025-10-15", { zone: NY }));
		expect(await countRows(sql`SELECT COUNT(*) AS count FROM day_records WHERE user_id = ${user.id}`)).toBe(1);

		// Rejected settings update (invalid forgottenTimerHours) must leave cache intact
		const badSettings = await settingsService.updateUserSettings(
			{ ...user, emailVerified: true },
			{
				username: user.username,
				email: user.email,
				timeZoneId: user.timezoneId,
				entryFillType: "end_time",
				percentageCalculationType: "weight_per_goal",
				forgottenTimerHours: 999,
			},
			{ VerifiedPasswordHash: null, BrowserSignedInAt: null },
		);
		expect(badSettings.Success).toBe(false);
		expect(await countRows(sql`SELECT COUNT(*) AS count FROM day_records WHERE user_id = ${user.id}`)).toBe(1);

		const renamed = await settingsService.updateUserSettings(
			{ ...user, emailVerified: true },
			{ username: "Renamed", email: user.email, timeZoneId: user.timezoneId, entryFillType: "end_time", percentageCalculationType: "weight_per_goal" },
			{ VerifiedPasswordHash: null, BrowserSignedInAt: null },
		);
		expect(renamed.Success).toBe(true);
		expect(await countRows(sql`SELECT COUNT(*) AS count FROM day_records WHERE user_id = ${user.id}`)).toBe(1);

		// Rejected goal creation must leave cache intact
		const badGoal = await goalService.createGoal(user.id, {
			name: "",
			code: "",
			color: "invalid",
			weight: 0,
			favorite: false,
			buckets: [],
			goalRanges: [],
		});
		expect(badGoal.success).toBe(false);
		expect(await countRows(sql`SELECT COUNT(*) AS count FROM day_records WHERE user_id = ${user.id}`)).toBe(1);

		// Soft-deleting an unused bucket must leave historical day cache intact
		const unusedBucket = await createBucket(user.id, { name: "Unused", code: "UNU" });
		expect(await bucketService.deleteBucket(unusedBucket, user.id)).toBe(true);
		expect(await countRows(sql`SELECT COUNT(*) AS count FROM day_records WHERE user_id = ${user.id}`)).toBe(1);
	});

	it("C1: moving an entry to another past day refreshes the day it moved TO", async () => {
		const user = await createUser({ timezone: NY });
		const bucketId = await createBucket(user.id);
		await createGoal(user.id, { bucketIds: [bucketId], ranges: [{ minimum: 2 * HOUR, maximum: null }] });

		// An anchor entry on Monday so neither day is "before the first entry".
		await createEntry(user.id, { bucketId, startTime: at("2024-03-04", "08:00"), endTime: at("2024-03-04", "08:30") });
		// The entry the user logged on the wrong day: Tuesday instead of Friday.
		const entryId = await createEntry(user.id, {
			bucketId,
			startTime: at("2024-03-05", "09:00"),
			endTime: at("2024-03-05", "11:00"),
		});

		// The user opens the month grid: both days are cached.
		const before = await dayRecordService.getDayRecordsForRange(user.id, "2024-03-05", "2024-03-08");
		expect(before.map((record) => record.totalPercentage)).toEqual([100, 0, 0, 0]);

		// They fix the date: 09:00–11:00 on Friday.
		const ok = await entryService.editEntry(user.id, {
			id: entryId,
			startTime: at("2024-03-08", "09:00"),
			endTime: at("2024-03-08", "11:00"),
			newTags: [],
		});
		expect(ok).toEqual({ success: true });

		const after = await dayRecordService.getDayRecordsForRange(user.id, "2024-03-05", "2024-03-08");
		// Expected [0, 0, 0, 100]. Actual: [0, 0, 0, 0] — Friday is still served
		// from its stale cache row: editEntry refreshes the days around the
		// entry's OLD interval only (a move of a day or less happens to be
		// covered by getDaysAcrossTimezones' ±1-day padding).
		expect(after.map((record) => record.totalPercentage)).toEqual([0, 0, 0, 100]);
	});

	it("C2: deleting an entry refreshes the day it was on", async () => {
		const user = await createUser({ timezone: NY });
		const bucketId = await createBucket(user.id);
		await createGoal(user.id, { bucketIds: [bucketId], ranges: [{ minimum: 2 * HOUR, maximum: null }] });

		await createEntry(user.id, { bucketId, startTime: at("2024-03-04", "08:00"), endTime: at("2024-03-04", "08:30") });
		const entryId = await createEntry(user.id, {
			bucketId,
			startTime: at("2024-03-05", "09:00"),
			endTime: at("2024-03-05", "11:00"),
		});

		await dayRecordService.getDayRecordsForRange(user.id, "2024-03-05", "2024-03-05");
		expect(await cachedPercentage(user.id, "2024-03-05")).toBe("100.00");

		expect(await entryService.deleteEntryById(entryId, user.id)).toBe(true);

		const [record] = await dayRecordService.getDayRecordsForRange(user.id, "2024-03-05", "2024-03-05");
		// Expected 0 (the day is now empty). Actual: 100, from the cache.
		expect(record!.totalPercentage).toBe(0);
	});

	it("C3: switching the percentage calculation type re-scores days already cached", async () => {
		const settingsService = resolve("settingsService");
		const user = await createUser({ timezone: NY, percentageCalculationType: "weight_per_goal" });
		const bucketA = await createBucket(user.id);
		const bucketB = await createBucket(user.id);
		// Goal A: 1h minimum, met. Goal B: 3h minimum, 1h done.
		await createGoal(user.id, { bucketIds: [bucketA], ranges: [{ minimum: HOUR, maximum: null }] });
		await createGoal(user.id, { bucketIds: [bucketB], ranges: [{ minimum: 3 * HOUR, maximum: null }] });
		for (const isoDate of ["2024-03-05", "2024-03-06"]) {
			await createEntry(user.id, { bucketId: bucketA, startTime: at(isoDate, "09:00"), endTime: at(isoDate, "10:00") });
			await createEntry(user.id, { bucketId: bucketB, startTime: at(isoDate, "11:00"), endTime: at(isoDate, "12:00") });
		}

		// Tuesday is viewed (cached) before the switch; Wednesday is not.
		await dayRecordService.getDayRecordsForRange(user.id, "2024-03-05", "2024-03-05");

		const result = await settingsService.updateUserSettings(
			{ id: user.id, username: user.username, email: user.email, emailVerified: true },
			{
				username: user.username,
				email: user.email,
				timeZoneId: user.timezoneId,
				entryFillType: "end_time",
				percentageCalculationType: "weight_per_minute",
			},
			{ VerifiedPasswordHash: null, BrowserSignedInAt: null },
		);
		expect(result.Success).toBe(true);

		const records = await dayRecordService.getDayRecordsForRange(user.id, "2024-03-05", "2024-03-06");
		// Two identical days must score identically. weight_per_minute gives
		// (1h + 1h) / (1h + 3h) = 50%; weight_per_goal gave (1 + 1/3) / 2 = 66.67%.
		// Actual: [66.67, 50] — the grid mixes the two modes.
		expect(records[0]!.totalPercentage).toBeCloseTo(records[1]!.totalPercentage!, 2);
	});
});

describe("percentage math", () => {
	const dayRecordService = resolve("dayRecordService");

	it("C4: weight_per_minute with only max-only goals yields a real number, not NaN", async () => {
		const user = await createUser({ timezone: NY, percentageCalculationType: "weight_per_minute" });
		const bucketId = await createBucket(user.id);
		// "At most 1h of social media" — no minimum.
		await createGoal(user.id, { bucketIds: [bucketId], ranges: [{ minimum: null, maximum: HOUR }] });
		await createEntry(user.id, { bucketId, startTime: at("2024-03-05", "09:00"), endTime: at("2024-03-05", "09:30") });

		const [record] = await dayRecordService.getDayRecordsForRange(user.id, "2024-03-05", "2024-03-05");

		// Actual: NaN (0 / 0), written to day_records as 'NaN', and sent to the
		// client as JSON null — the day renders as blank / "no data".
		expect(record!.totalPercentage).toBe(100);
		expect(await cachedPercentage(user.id, "2024-03-05")).not.toBe("NaN");
	});
});

describe("UTC-midnight DateTimes and 'now'", () => {
	afterEach(() => {
		vi.useRealTimers();
	});

	it("C7: editing an entry in the evening (west of UTC) does not cache tomorrow", async () => {
		const dayRecordService = resolve("dayRecordService");
		const entryService = resolve("entryService");
		const LA = "America/Los_Angeles";
		const user = await createUser({ timezone: LA });
		const bucketId = await createBucket(user.id);
		await createGoal(user.id, { bucketIds: [bucketId], ranges: [{ minimum: HOUR, maximum: null }] });

		// It is 20:00 on Tuesday 2024-03-05 in Los Angeles (04:00 UTC Wednesday).
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(DateTime.fromISO("2024-03-05T20:00", { zone: LA }).toJSDate());

		await createEntry(user.id, { bucketId, startTime: at("2024-03-04", "08:00", LA), endTime: at("2024-03-04", "09:00", LA) });
		const entryId = await createEntry(user.id, {
			bucketId,
			startTime: at("2024-03-05", "09:00", LA),
			endTime: at("2024-03-05", "09:30", LA),
		});
		await entryService.editEntry(user.id, { id: entryId, description: "typo fix", newTags: [] });

		// Expected: no cache row for Wednesday, which has not started yet.
		// Actual: a 0.00 row for 2024-03-06, written because getDaysAcrossTimezones
		// hands getDayRecord a UTC-midnight DateTime that is already "past".
		expect.soft(await cachedPercentage(user.id, "2024-03-06")).toBeNull();

		// Wednesday: the user tracks 2h with the timer only. Flows never refresh
		// the cache, and nothing reads Wednesday while it is "today".
		vi.setSystemTime(DateTime.fromISO("2024-03-06T08:00", { zone: LA }).toJSDate());
		await createFlow(user.id, { bucketId, startTime: at("2024-03-06", "08:00", LA) });
		vi.setSystemTime(DateTime.fromISO("2024-03-06T10:00", { zone: LA }).toJSDate());
		await resolve("flowService").stopFlow(user.id);

		// Thursday: the month grid.
		vi.setSystemTime(DateTime.fromISO("2024-03-07T09:00", { zone: LA }).toJSDate());
		const [wednesday] = await dayRecordService.getDayRecordsForRange(user.id, "2024-03-06", "2024-03-06");
		// Expected 100 (2h logged against a 1h minimum). Actual: 0, the stale row.
		expect(wednesday!.totalPercentage).toBe(100);
	});

	it("C8: GET record/[day] reports today for an account east of the server's zone", async () => {
		const dayRecordService = resolve("dayRecordService");
		const TOKYO = "Asia/Tokyo";
		const user = await createUser({ timezone: TOKYO });
		const bucketId = await createBucket(user.id);
		await createGoal(user.id, { bucketIds: [bucketId], ranges: [{ minimum: HOUR, maximum: null }] });
		await createEntry(user.id, { bucketId, startTime: at("2024-03-04", "08:00", TOKYO), endTime: at("2024-03-04", "09:00", TOKYO) });
		await createEntry(user.id, { bucketId, startTime: at("2024-03-06", "07:00", TOKYO), endTime: at("2024-03-06", "08:00", TOKYO) });

		// 08:30 on Wednesday in Tokyo = 23:30 Tuesday UTC.
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(DateTime.fromISO("2024-03-06T08:30", { zone: TOKYO }).toJSDate());

		// server/api/record/[day].get.ts does `DateTime.fromISO(params.day)`, i.e.
		// in the server process's zone; production containers run in UTC.
		const day = DateTime.fromISO("2024-03-06", { zone: "utc" });
		const record = await dayRecordService.getDayRecord(user.id, day);

		// Expected 100 (today, 1h logged). Actual: null — "future day".
		expect(record.totalPercentage).toBe(100);
	});
});

describe("flows and the cache", () => {
	it("C9: splitting a running flow back into yesterday refreshes yesterday", async () => {
		const dayRecordService = resolve("dayRecordService");
		const flowService = resolve("flowService");
		const user = await createUser({ timezone: NY });
		const bucketId = await createBucket(user.id);
		const otherBucket = await createBucket(user.id);
		await createGoal(user.id, { bucketIds: [bucketId], ranges: [{ minimum: HOUR, maximum: null }] });

		const now = DateTime.now().setZone(NY);
		const yesterday = now.minus({ days: 1 });
		await createEntry(user.id, {
			bucketId: otherBucket,
			startTime: Math.floor(yesterday.minus({ days: 1 }).startOf("day").plus({ hours: 8 }).toSeconds()),
			endTime: Math.floor(yesterday.minus({ days: 1 }).startOf("day").plus({ hours: 9 }).toSeconds()),
		});

		// A flow started yesterday at 21:00 and is still running.
		const flowStart = Math.floor(yesterday.startOf("day").plus({ hours: 21 }).toSeconds());
		await createFlow(user.id, { bucketId, startTime: flowStart });

		// Yesterday gets cached (month grid opened this morning): 0%.
		await dayRecordService.getDayRecord(user.id, yesterday);
		expect(await cachedPercentage(user.id, yesterday.toISODate()!)).toBe("0.00");

		// The user splits the flow at 23:00 yesterday: 21:00–23:00 is banked.
		const splitAt = flowStart + 2 * HOUR;
		expect(await flowService.splitFlow(user.id, { splitTimestamp: splitAt, timeBucketId: otherBucket })).toBe(true);

		const record = await dayRecordService.getDayRecord(user.id, yesterday);
		// Expected 100 (2h banked into yesterday). Actual: 0 from the cache.
		expect(record.totalPercentage).toBe(100);
	});
});

describe("concurrent cache writes", () => {
	it("C12: two simultaneous reads of an uncached day leave one cache row, and a refresh replaces it", async () => {
		const dayRecordService = resolve("dayRecordService");
		const entryService = resolve("entryService");
		const user = await createUser({ timezone: NY });
		const bucketId = await createBucket(user.id);
		await createGoal(user.id, { bucketIds: [bucketId], ranges: [{ minimum: 2 * HOUR, maximum: null }] });
		await createEntry(user.id, { bucketId, startTime: at("2024-03-04", "08:00"), endTime: at("2024-03-04", "08:30") });

		// Two tabs (or the web grid and the iOS app) open the same month at once.
		await Promise.all(Array.from({ length: 10 }, () => dayRecordService.getDayRecordsForRange(user.id, "2024-03-05", "2024-03-05")));
		const rows = await query<{ count: string }>(
			sql`SELECT COUNT(*) AS count FROM day_records WHERE user_id = ${user.id} AND date = '2024-03-05'`,
		);
		const duplicates = Number(rows[0]!.count);

		// Then a 2h entry is added to that day, which force-refreshes it.
		await entryService.createEntry(user.id, {
			timeBucketId: bucketId,
			startTime: at("2024-03-05", "09:00"),
			endTime: at("2024-03-05", "11:00"),
			newTags: [],
		});
		await dayRecordService.getDayRecordsForRange(user.id, "2024-03-05", "2024-03-05");
		const percentages = await query<{ cached_percentage: string }>(
			sql`SELECT cached_percentage FROM day_records WHERE user_id = ${user.id} AND date = '2024-03-05' ORDER BY id`,
		);

		// Expected: one row, 100.00. Actual (when the race hits): two rows,
		// ['0.00', '100.00'] — the refresh deleted only the first row it found,
		// and getDayRecordByDate (no ORDER BY) may serve the stale 0.00 one.
		const [served] = await dayRecordService.getDayRecordsForRange(user.id, "2024-03-05", "2024-03-05");

		expect({ duplicates, cached: percentages.map((row) => row.cached_percentage), served: served!.totalPercentage }).toEqual({
			duplicates: 1,
			cached: ["100.00"],
			served: 100,
		});
	});
});


describe("transactional cache lifecycle", () => {
    async function fixture() {
        const user = await createUser({ timezone: NY });
        const bucket = await createBucket(user.id);
        const goal = await createGoal(user.id, { bucketIds: [bucket], ranges: [{ minimum: HOUR, maximum: null }] });
        await createEntry(user.id, { bucketId: bucket, startTime: at("2024-03-04", "09:00"), endTime: at("2024-03-04", "10:00") });
        const entry = await createEntry(user.id, { bucketId: bucket, startTime: at("2024-03-05", "09:00"), endTime: at("2024-03-05", "10:00") });
        await resolve("dayRecordService").getDayRecordsForRange(user.id, "2024-03-05", "2024-03-05");
        expect(await cachedPercentage(user.id, "2024-03-05")).toBe("100.00");
        return { user, bucket, goal, entry };
    }

    it.each(["entry create", "entry edit", "entry split", "entry delete", "flow stop", "flow switch", "flow adjust", "flow split", "bucket delete", "bucket restore", "bucket permanent delete", "goal create", "goal edit", "goal delete", "override create", "override edit", "override delete", "timezone", "split setting"])("maintains a coherent cache after %s", async kind => {
        const { user, bucket, goal, entry } = await fixture();
        const entries = resolve("entryService");
        const flows = resolve("flowService");
        const buckets = resolve("bucketService");
        const goals = resolve("goalService");
        const overrides = resolve("goalOverrideService");
        const goalInput = { name: "Cache goal", code: "CGL", color: "#336699", weight: 1, favorite: false, buckets: [bucket], goalRanges: [{ Minimum: HOUR, Maximum: null, TimeType: "all_days" }] };
        const overrideInput = { timeGoalId: goal, date: "2024-03-05", minimum: 7200, maximum: null, reason: "test" };
        if (kind.startsWith("flow")) await createFlow(user.id, { bucketId: bucket, startTime: at("2024-03-05", "11:00") });
        if (kind === "bucket restore" || kind === "bucket permanent delete") await query(sql`UPDATE time_buckets SET deleted=true WHERE id=${bucket}`);
        let overrideId = 0;
        if (kind === "override edit" || kind === "override delete") {
            const rows = await query<{ id: number }>(sql`INSERT INTO time_goal_overrides (time_goal_id,date,minimum,reason) VALUES (${goal},'2024-03-05',3600,'test') RETURNING id`);
            overrideId = rows[0]!.id;
        }
        switch (kind) {
            case "entry create": await entries.createEntry(user.id, { timeBucketId: bucket, startTime: at("2024-03-05", "11:00"), endTime: at("2024-03-05", "12:00"), newTags: [] }); break;
            case "entry edit": await entries.editEntry(user.id, { id: entry, description: "edited", newTags: [] }); break;
            case "entry split": await entries.splitEntry(user.id, { id: entry, splitTimestamp: at("2024-03-05", "09:30") }); break;
            case "entry delete": await entries.deleteEntryById(entry, user.id); break;
            case "flow stop": await flows.stopFlow(user.id); break;
            case "flow switch": await flows.newFlow(user.id, { timeBucketId: bucket }); break;
            case "flow adjust": expect(await flows.replaceFlow(user.id, { timeBucketId: bucket, description: "Edited" })).toBe(true); break;
            case "flow split": await flows.splitFlow(user.id, { splitTimestamp: at("2024-03-05", "12:00") }); break;
            case "bucket delete": await buckets.deleteBucket(bucket, user.id); break;
            case "bucket restore": await buckets.restoreBucket(bucket, user.id); break;
            case "bucket permanent delete": await buckets.permanentlyDeleteBucket(bucket, user.id); break;
            case "goal create": expect((await goals.createGoal(user.id, goalInput)).success).toBe(true); break;
            case "goal edit": expect((await goals.updateGoal(user.id, goal, goalInput)).success).toBe(true); break;
            case "goal delete": await goals.deleteGoal(goal, user.id); break;
            case "override create": await overrides.createOverride(user.id, overrideInput); break;
            case "override edit": await overrides.updateOverride(user.id, overrideId, overrideInput); break;
            case "override delete": await overrides.deleteOverride(overrideId, user.id); break;
            case "timezone": await resolve("settingsService").updateTimezoneByName(user.id, user.username, "Asia/Tokyo"); break;
            case "split setting": await resolve("settingsService").updateUserSettings({ ...user, emailVerified: true }, { username: user.username, email: user.email, timeZoneId: user.timezoneId, entryFillType: "split_time", percentageCalculationType: "weight_per_goal" }, { VerifiedPasswordHash: null, BrowserSignedInAt: null }); break;
        }
        const retainsHistory = kind === "bucket delete" || kind === "bucket restore" || kind === "timezone";
        expect(await cachedPercentage(user.id, "2024-03-05")).toBe(retainsHistory ? "100.00" : null);
        const records = resolve("dayRecordService");
        const day = DateTime.fromISO("2024-03-05", { zone: "utc" });
        expect((await records.getDayRecord(user.id, day)).totalPercentage).toBe((await records.getDayRecord(user.id, day, true)).totalPercentage);
    });

    it("rolls back source writes and invalidation together when invalidation fails", async () => {
        const { user, entry } = await fixture();
        const repository = resolve("dayRecordRepository");
        const spy = vi.spyOn(repository, "invalidateCache").mockRejectedValueOnce(new Error("cache deletion failed"));
        try {
            await expect(resolve("entryService").deleteEntryById(entry, user.id)).rejects.toThrow("cache deletion failed");
        } finally { spy.mockRestore(); }
        expect(await resolve("entryService").getEntryById(entry, user.id)).not.toBeNull();
        expect(await cachedPercentage(user.id, "2024-03-05")).toBe("100.00");
    });

    it("rolls back the parent when child publication fails", async () => {
        const { user } = await fixture();
        const repository = resolve("dayRecordRepository");
        const spy = vi.spyOn(repository, "createDayRecordGoalInstances").mockRejectedValueOnce(new Error("child failure"));
        try {
            await expect(resolve("dayRecordService").getDayRecord(user.id, DateTime.fromISO("2024-03-06"))).rejects.toThrow("child failure");
        } finally { spy.mockRestore(); }
        expect(await cachedPercentage(user.id, "2024-03-06")).toBeNull();
    });

    it("enforces uniqueness even for a caller bypassing the cache service", async () => {
        const { user } = await fixture();
        await expect(query(sql`INSERT INTO day_records (user_id,date,cached_percentage,last_updated) VALUES (${user.id},'2024-03-05',0,'2024-03-05')`)).rejects.toMatchObject({ cause: { code: "23505" } });
    });
});


describe("cache publication and write serialization", () => {
    it("a writer waiting on a slow publisher evicts that publication before committing", async () => {
        const user = await createUser({ timezone: NY });
        const bucket = await createBucket(user.id);
        await createGoal(user.id, { bucketIds: [bucket], ranges: [{ minimum: 2 * HOUR, maximum: null }] });
        await createEntry(user.id, { bucketId: bucket, startTime: at("2024-03-05", "09:00"), endTime: at("2024-03-05", "10:00") });
        const repo = resolve("dayRecordRepository");
        const original = repo.createDayRecord.bind(repo);
        let calculated!: () => void;
        let release!: () => void;
        const ready = new Promise<void>(resolve => { calculated = resolve; });
        const gate = new Promise<void>(resolve => { release = resolve; });
        const spy = vi.spyOn(repo, "createDayRecord").mockImplementationOnce(async row => { calculated(); await gate; return await original(row); });
        const records = resolve("dayRecordService");
        const day = DateTime.fromISO("2024-03-05", { zone: "utc" });
        const slow = records.getDayRecord(user.id, day);
        await ready;
        const writing = resolve("entryService").createEntry(user.id, { timeBucketId: bucket, startTime: at("2024-03-05", "10:00"), endTime: at("2024-03-05", "11:00"), newTags: [] });
        release();
        try {
            expect((await slow).totalPercentage).toBe(50);
            expect(await writing).toBeGreaterThan(0);
            expect(await cachedPercentage(user.id, "2024-03-05")).toBeNull();
            expect((await records.getDayRecord(user.id, day)).totalPercentage).toBe(100);
        } finally { spy.mockRestore(); }
    });

    it.each(["NaN", "Infinity", "-Infinity"])("rejects non-finite database score %s", async score => {
        const user = await createUser();
        await expect(query(sql`INSERT INTO day_records (user_id,date,cached_percentage,last_updated) VALUES (${user.id},'2024-03-05',${score}::numeric,'2024-03-05')`)).rejects.toMatchObject({ cause: { code: "23514" } });
    });
});
