import { afterEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { DateTime } from "luxon";
import { sql } from "drizzle-orm";
import { getDb } from "~~/shared/db";
import { entryTags, userTimezoneHistory } from "~~/shared/db/schema";
import { countRows, query } from "../helpers/database";
import { resolve } from "../helpers/container";
import {
	createBucket,
	createEntry,
	createFlow,
	createGoal,
	createGoalOverride,
	createTag,
	createUser,
	timezoneIdFor,
} from "../helpers/factories";

const HOUR = 3600;
const sec = (iso: string) => Math.floor(DateTime.fromISO(iso, { zone: "utc" }).toSeconds());

/** Captures every non-transaction-control SQL string issued while `work` runs. */
async function captureSql<T>(work: () => Promise<T>): Promise<{ result: T; statements: string[] }> {
	const statements: string[] = [];
	const original = pg.Client.prototype.query;
	const wrapped = function (this: pg.Client, ...args: unknown[]) {
		const first = args[0];
		const text = typeof first === "string"
			? first
			: first != null && typeof first === "object" && "text" in first && typeof first.text === "string"
				? first.text
				: "";
		const trimmed = text.trim();
		if (trimmed && !/^(BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE|SET\s+TRANSACTION|START\s+TRANSACTION)\b/i.test(trimmed)) {
			statements.push(trimmed);
		}
		return (original as (...a: unknown[]) => unknown).apply(this, args);
	};
	pg.Client.prototype.query = wrapped as typeof pg.Client.prototype.query;
	try {
		const result = await work();
		return { result, statements };
	} finally {
		pg.Client.prototype.query = original;
	}
}

describe("Range batching, watch caching, and composite deduplication (#396)", () => {
	const dayRecordService = resolve("dayRecordService");
	const percentageService = resolve("percentageService");
	const compositeService = resolve("compositeService");
	const timezoneService = resolve("timezoneService");

	afterEach(() => {
		vi.useRealTimers();
	});

	describe("42-day batch equivalence against per-day calculation", () => {
		const combinations = [
			["end_time", "weight_per_goal"],
			["start_time", "weight_per_goal"],
			["split_time", "weight_per_goal"],
			["end_time", "weight_per_minute"],
			["start_time", "weight_per_minute"],
			["split_time", "weight_per_minute"],
		] as const;

		it.each(combinations)(
			"matches per-day calculateDayPercentageFromRange over 42 days under %s + %s (overrides, midnight crossings, multi-day entry, goal versioning, timezone moves, DST, running timer)",
			async (entryFillType, percentageCalculationType) => {
				// 2026-03-22 15:00 EDT (19:00Z): range 2026-02-09..2026-03-22 (42 days)
				// covers NY spring DST (2026-03-08) plus timezone moves Chicago → NY → LA.
				const nowSec = sec("2026-03-22T19:00:00Z");
				vi.useFakeTimers({ toFake: ["Date"], now: nowSec * 1000 });

				const user = await createUser({
					timezone: "America/Los_Angeles",
					entryFillType,
					percentageCalculationType,
				});
				await getDb().insert(userTimezoneHistory).values([
					{ user_id: user.id, timezone_id: await timezoneIdFor("America/Chicago"), changed_at: 0, changed_by: "signup" },
					{ user_id: user.id, timezone_id: await timezoneIdFor("America/New_York"), changed_at: sec("2026-02-20T18:00:00Z"), changed_by: "travel" },
					{ user_id: user.id, timezone_id: user.timezoneId, changed_at: sec("2026-03-15T20:00:00Z"), changed_by: "travel" },
				]);

				const work = await createBucket(user.id, { code: "WRK" });
				const leisure = await createBucket(user.id, { code: "LSR" });

				// Goal 1: edited mid-range on 2026-03-01 (superseded by Goal 1 v2).
				const editCutover = sec("2026-03-01T15:00:00Z");
				const goal1Old = await createGoal(user.id, {
					bucketIds: [work],
					weight: "2",
					ranges: [
						{ minimum: 4 * HOUR, maximum: null, timeType: "weekdays" },
						{ minimum: 2 * HOUR, maximum: null, timeType: "weekends" },
					],
					periodStart: sec("2026-02-01T00:00:00Z"),
					periodEnd: editCutover,
				});
				const goal1New = await createGoal(user.id, {
					bucketIds: [work],
					weight: "3",
					ranges: [{ minimum: 5 * HOUR, maximum: null, timeType: "all_days" }],
					periodStart: editCutover,
					periodEnd: null,
				});
				// Goal 2: capped goal (tests over-target penalty).
				const goal2 = await createGoal(user.id, {
					bucketIds: [leisure],
					weight: "1",
					ranges: [{ minimum: 0, maximum: 2 * HOUR, timeType: "all_days" }],
					periodStart: sec("2026-02-01T00:00:00Z"),
				});

				// Overrides on specific days (both old and new goal versions).
				await createGoalOverride(goal1Old, { date: "2026-02-15", minimum: 1 * HOUR, maximum: 3 * HOUR, reason: "Light day" });
				await createGoalOverride(goal1New, { date: "2026-03-10", minimum: null, maximum: null, reason: "Day off" });
				await createGoalOverride(goal2, { date: "2026-03-08", minimum: 0, maximum: 4 * HOUR, reason: "Weekend movie" });

				// First entry on 2026-02-09 so all 42 days are reportable.
				await createEntry(user.id, { bucketId: work, startTime: sec("2026-02-09T15:00:00Z"), endTime: sec("2026-02-09T18:00:00Z") });
				// Midnight-crossing entry on 2026-02-14 → 2026-02-15 in Chicago (CST = UTC-6).
				await createEntry(user.id, { bucketId: work, startTime: sec("2026-02-15T04:30:00Z"), endTime: sec("2026-02-15T07:30:00Z") });
				// Multi-day (> 24h) entry spanning 2026-02-24..2026-02-26 in NY (EST = UTC-5).
				await createEntry(user.id, { bucketId: leisure, startTime: sec("2026-02-24T22:00:00Z"), endTime: sec("2026-02-26T04:00:00Z") });
				// DST spring-forward entry in NY on 2026-03-08.
				await createEntry(user.id, { bucketId: leisure, startTime: sec("2026-03-08T05:30:00Z"), endTime: sec("2026-03-08T09:30:00Z") });
				// Entry on goal-override day and timezone-change day.
				await createEntry(user.id, { bucketId: work, startTime: sec("2026-03-10T14:00:00Z"), endTime: sec("2026-03-10T16:00:00Z") });
				await createEntry(user.id, { bucketId: work, startTime: sec("2026-03-15T18:00:00Z"), endTime: sec("2026-03-15T23:00:00Z") });
				// Today's entry + running timer crossing LA midnight into today (2026-03-22).
				await createEntry(user.id, { bucketId: work, startTime: sec("2026-03-22T15:00:00Z"), endTime: sec("2026-03-22T17:00:00Z") });
				await createFlow(user.id, { bucketId: work, startTime: sec("2026-03-22T06:00:00Z") });

				const startDate = "2026-02-09";
				const endDate = "2026-03-22";
				const timeline = await timezoneService.getTimeline(user.id);

				// Reference: per-day calculateDayPercentageFromRange (old path).
				const expected: { totalPercentage: number; goalStatuses: { goalId: number; duration: number; min: number | null; max: number | null; overrideId: number | null; goalAddedUpdated: boolean }[] }[] = [];
				for (let d = DateTime.fromISO(startDate, { zone: "utc" }); d.toISODate()! <= endDate; d = d.plus({ days: 1 })) {
					const iso = d.toISODate()!;
					const bounds = timeline.bounds(iso);
					const single = await percentageService.calculateDayPercentageFromRange(
						user.id,
						d,
						bounds.dayStart,
						bounds.nextDayStart,
						nowSec >= bounds.nextDayStart,
					);
					expected.push({
						totalPercentage: single.totalPercentage,
						goalStatuses: single.goalStatuses.map((s) => ({
							goalId: s.goalId,
							duration: s.duration,
							min: s.min,
							max: s.max,
							overrideId: s.overrideId,
							goalAddedUpdated: s.goalAddedUpdated,
						})),
					});
				}

				// Cold batched read.
				const cold = await dayRecordService.getDayRecordsForRange(user.id, startDate, endDate);
				// Warm cached read.
				const warm = await dayRecordService.getDayRecordsForRange(user.id, startDate, endDate);

				expect(cold).toHaveLength(42);
				expect(warm).toHaveLength(42);

				for (let i = 0; i < 42; i++) {
					expect(cold[i]!.totalPercentage).toBeCloseTo(expected[i]!.totalPercentage, 10);
					// Cached rows store 2 decimals.
					expect(warm[i]!.totalPercentage).toBeCloseTo(expected[i]!.totalPercentage, 2);

					const project = (statuses: typeof cold[number]["goalStatuses"]) =>
						statuses.map((s) => ({
							goalId: s.goalId,
							duration: s.duration,
							min: s.min,
							max: s.max,
							overrideId: s.overrideId,
							goalAddedUpdated: s.goalAddedUpdated,
						}));
					expect(project(cold[i]!.goalStatuses)).toEqual(expected[i]!.goalStatuses);
					expect(project(warm[i]!.goalStatuses)).toEqual(expected[i]!.goalStatuses);
				}
			},
		);
	});

	it("keeps cold month-report query count constant between 14 and 42 days", async () => {
		const user = await createUser({ timezone: "America/New_York" });
		const bucketId = await createBucket(user.id);
		await createGoal(user.id, { bucketIds: [bucketId], periodStart: sec("2025-01-01T00:00:00Z") });
		await createEntry(user.id, {
			bucketId,
			startTime: sec("2025-01-01T14:00:00Z"),
			endTime: sec("2025-01-01T15:00:00Z"),
		});

		const run14 = await captureSql(() => dayRecordService.getDayRecordsForRange(user.id, "2025-02-01", "2025-02-14"));
		await query(sql`DELETE FROM day_record_goal_instances WHERE day_record_id IN (SELECT id FROM day_records WHERE user_id = ${user.id})`);
		await query(sql`DELETE FROM day_records WHERE user_id = ${user.id}`);
		const run42 = await captureSql(() => dayRecordService.getDayRecordsForRange(user.id, "2025-02-01", "2025-03-14"));

		expect(run14.result).toHaveLength(14);
		expect(run42.result).toHaveLength(42);
		expect(run42.statements.length).toBe(run14.statements.length);
		expect(run42.statements.length).toBeLessThanOrEqual(15);
	});

	describe("watch/percentages caching and precision", () => {
		it("caches the six past days on the first call, reads them from cache on the second, and avoids double-rounding at 49.49625%", async () => {
			vi.useFakeTimers({ toFake: ["Date"], now: sec("2026-06-13T17:00:00Z") * 1000 });
			const user = await createUser({ timezone: "America/New_York", percentageCalculationType: "weight_per_goal" });
			const bucketId = await createBucket(user.id);
			// 39597 / 80000 = 49.49625% → rounds to "49.50" in day_records, must stay "49%" in watch.
			await createGoal(user.id, {
				bucketIds: [bucketId],
				ranges: [{ minimum: 80000, maximum: null }],
				periodStart: sec("2026-06-01T00:00:00Z"),
			});
			// Seed first entry on 2026-06-06 and the tricky duration on 2026-06-10.
			await createEntry(user.id, { bucketId, startTime: sec("2026-06-06T14:00:00Z"), endTime: sec("2026-06-06T15:00:00Z") });
			await createEntry(user.id, { bucketId, startTime: sec("2026-06-10T06:00:00Z"), endTime: sec("2026-06-10T06:00:00Z") + 39597 });
			await createEntry(user.id, { bucketId, startTime: sec("2026-06-13T13:00:00Z"), endTime: sec("2026-06-13T15:00:00Z") });

			const first = await captureSql(() => dayRecordService.getRecentDayPercentages(user.id));
			const second = await captureSql(() => dayRecordService.getRecentDayPercentages(user.id));

			expect(first.result).toEqual(second.result);
			// 2026-06-10 is index 3 (06/07, 06/08, 06/09, 06/10, 06/11, 06/12, 06/13)
			expect(first.result[3]).toEqual({ date: "06/10", day: "Wed", percentage: "49%" });
			expect(second.result[3]).toEqual({ date: "06/10", day: "Wed", percentage: "49%" });

			// Six past days cached (not today), and warm call only queries time_entries once (for today) + MIN cutoffs.
			expect(await countRows(sql`SELECT COUNT(*) AS count FROM day_records WHERE user_id = ${user.id}`)).toBe(6);
			expect(await countRows(sql`SELECT COUNT(*) AS count FROM day_record_goal_instances WHERE day_record_id IN (SELECT id FROM day_records WHERE user_id = ${user.id})`)).toBe(6);
			const entryRangeQueriesOnWarm = second.statements.filter((s) => /from "time_entries"/i.test(s) && !/min\(/i.test(s));
			expect(entryRangeQueriesOnWarm).toHaveLength(1);

			// A subsequent month report reads those cached days directly with full goalStatuses.
			const monthRecords = await dayRecordService.getDayRecordsForRange(user.id, "2026-06-07", "2026-06-12");
			expect(monthRecords[3]!.goalStatuses).toHaveLength(1);
			expect(monthRecords[3]!.goalStatuses[0]!.duration).toBe(39597);
		});

		it("keeps returning 100% for a maximum-only goal on a zero-entry account without polluting day_records", async () => {
			vi.useFakeTimers({ toFake: ["Date"], now: sec("2026-06-13T17:00:00Z") * 1000 });
			const user = await createUser({ timezone: "America/New_York" });
			const bucketId = await createBucket(user.id);
			await createGoal(user.id, {
				bucketIds: [bucketId],
				ranges: [{ minimum: null, maximum: 3600 }],
				periodStart: sec("2026-06-01T00:00:00Z"),
			});

			const result = await dayRecordService.getRecentDayPercentages(user.id);

			expect(result.every((d) => d.percentage === "100%")).toBe(true);
			expect(await countRows(sql`SELECT COUNT(*) AS count FROM day_records WHERE user_id = ${user.id}`)).toBe(0);
		});
	});

	it("CompositeService.getDayComposite reads settings and entries once and populates tag_ids", async () => {
		const user = await createUser({ timezone: "America/New_York" });
		await getDb().insert(userTimezoneHistory).values({
			user_id: user.id,
			timezone_id: user.timezoneId,
			changed_at: 0,
			changed_by: "signup",
		});
		const bucketId = await createBucket(user.id);
		const tag1 = await createTag(user.id, { code: "FOC" });
		const tag2 = await createTag(user.id, { code: "REV" });
		await createGoal(user.id, { bucketIds: [bucketId], periodStart: sec("2026-06-01T00:00:00Z") });
		const entryId = await createEntry(user.id, {
			bucketId,
			startTime: sec("2026-06-10T14:00:00Z"),
			endTime: sec("2026-06-10T15:00:00Z"),
		});
		await getDb().insert(entryTags).values([
			{ entry_id: entryId, tag_id: tag1 },
			{ entry_id: entryId, tag_id: tag2 },
		]);

		const { result, statements } = await captureSql(() => compositeService.getDayComposite(user.id, "2026-06-10"));

		expect(result.entries).toHaveLength(1);
		expect(result.entries[0]!.tag_ids?.sort((a, b) => a - b)).toEqual([tag1, tag2].sort((a, b) => a - b));
		expect(result.dayPercentage).toBe(100);
		expect(statements.filter((s) => /from "time_entries"/i.test(s))).toHaveLength(1);
		expect(statements.filter((s) => /from "settings"/i.test(s))).toHaveLength(1);
	});
});
