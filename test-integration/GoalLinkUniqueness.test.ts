import { readFile } from "node:fs/promises";
import { DateTime } from "luxon";
import { describe, expect, it } from "vitest";
import { getDb } from "~~/shared/db";
import { timeGoalBuckets, timeGoalRanges } from "~~/shared/db/schema";
import { resolve } from "./helpers/container";
import { expectDatabaseError, openSeparateConnection } from "./helpers/database";
import {
	createBucket,
	createDayRecord,
	createEntry,
	createGoal,
	createGoalOverride,
	createUser,
} from "./helpers/factories";

/**
 * One bucket link per bucket, one range per day type and one override per day
 * for each goal version (migration 0028). The services refuse or collapse
 * repeats, and these indexes are what holds when a request races past them or
 * an API client posts what the forms never would.
 */
describe("goal link uniqueness", () => {
	it("refuses a bucket linked twice to one goal", async () => {
		const user = await createUser();
		const bucketId = await createBucket(user.id);
		const goalId = await createGoal(user.id, { bucketIds: [bucketId] });

		const error = await expectDatabaseError(async () =>
			getDb().insert(timeGoalBuckets).values({ time_goal_id: goalId, time_bucket_id: bucketId }),
		);

		expect(error.code).toBe("23505");
	});

	it("refuses a second range for one day type", async () => {
		const user = await createUser();
		const goalId = await createGoal(user.id, { bucketIds: [], ranges: [{ minimum: 3600, maximum: null, timeType: "monday" }] });

		const error = await expectDatabaseError(async () =>
			getDb().insert(timeGoalRanges).values({ time_goal_id: goalId, minimum: 0, maximum: null, time_type: "monday" }),
		);

		expect(error.code).toBe("23505");
	});

	it("SQL-3: refuses a second override for one day, so a cached day lists the goal once", async () => {
		// The explorer's test seeded two overrides for one day. That state can
		// no longer be written; the migration test below shows what becomes of
		// rows that already exist.
		const user = await createUser();
		const day = DateTime.fromISO("2024-06-03", { zone: user.timezoneName });
		const bucket = await createBucket(user.id);
		const goal = await createGoal(user.id, { bucketIds: [bucket] });
		const start = day.toSeconds() + 3600;
		await createEntry(user.id, { bucketId: bucket, startTime: start, endTime: start + 1200 });
		await createGoalOverride(goal, { date: "2024-06-03", minimum: 600, reason: "First save" });

		const error = await expectDatabaseError(async () =>
			createGoalOverride(goal, { date: "2024-06-03", minimum: 1800, reason: "Concurrent save" }),
		);
		expect(error.code).toBe("23505");

		const records = resolve("dayRecordService");
		const fresh = await records.getDayRecord(user.id, day);
		const cached = await records.getDayRecord(user.id, day);
		expect(fresh.goalStatuses.map((status) => status.goalId)).toEqual([goal]);
		expect(cached.goalStatuses.map((status) => status.goalId)).toEqual([goal]);
	});

	it("migration 0028 removes existing repeats, keeps a deterministic row of each, and clears the affected caches", async () => {
		// A database migrated from empty never holds a repeat, so this puts the
		// 0027 indexes back on a separate connection, writes the repeats an old
		// deployment can hold, runs 0028 over them, and rolls the whole thing
		// back: DDL is transactional, so the rest of the run sees the schema the
		// chain built.
		const user = await createUser();
		const bucketId = await createBucket(user.id);
		const otherBucketId = await createBucket(user.id);
		const goalId = await createGoal(user.id, {
			bucketIds: [bucketId, otherBucketId],
			ranges: [{ minimum: 3600, maximum: null, timeType: "all_days" }],
		});
		const firstOverride = await createGoalOverride(goalId, { date: "2024-06-03", minimum: 600, reason: "First save" });
		const affectedRecord = await createDayRecord(user.id, { date: "2024-06-03", goalId, duration: 1200 });

		// An account with no repeats keeps its cache.
		const bystander = await createUser();
		const bystanderBucket = await createBucket(bystander.id);
		const bystanderGoal = await createGoal(bystander.id, { bucketIds: [bystanderBucket] });
		const bystanderRecord = await createDayRecord(bystander.id, { date: "2024-06-03", goalId: bystanderGoal, duration: 60 });

		const migration = await readFile("drizzle/0028_goal_link_uniqueness.sql", "utf8");
		const client = await openSeparateConnection();
		const warnings: string[] = [];
		client.on("notice", (notice) => warnings.push(notice.message ?? ""));
		const rows = async <T>(text: string, values: unknown[] = []): Promise<T[]> => (await client.query(text, values)).rows as T[];

		try {
			await client.query("BEGIN");
			await client.query(`
				DROP INDEX time_goal_buckets_time_goal_id_time_bucket_id_idx;
				DROP INDEX time_goal_ranges_time_goal_id_time_type_idx;
				DROP INDEX time_goal_overrides_time_goal_id_date_idx;
				CREATE INDEX time_goal_buckets_time_goal_id_idx ON time_goal_buckets (time_goal_id);
				CREATE INDEX time_goal_ranges_time_goal_id_idx ON time_goal_ranges (time_goal_id);
				CREATE INDEX time_goal_overrides_time_goal_id_date_idx ON time_goal_overrides (time_goal_id, date);
			`);

			await client.query("INSERT INTO time_goal_buckets (time_goal_id, time_bucket_id) VALUES ($1, $2), ($1, $2)", [goalId, bucketId]);
			const [laterRange] = await rows<{ id: number }>(
				"INSERT INTO time_goal_ranges (time_goal_id, minimum, maximum, time_type) VALUES ($1, 7200, NULL, 'all_days') RETURNING id",
				[goalId],
			);
			const [laterOverride] = await rows<{ id: number }>(
				"INSERT INTO time_goal_overrides (time_goal_id, date, minimum, maximum, reason) VALUES ($1, '2024-06-03', 1800, NULL, 'Concurrent save') RETURNING id",
				[goalId],
			);

			for (const statement of migration.split("--> statement-breakpoint")) {
				await client.query(statement);
			}

			// One link per bucket, the other bucket untouched.
			const links = await rows<{ time_bucket_id: number; count: string }>(
				"SELECT time_bucket_id, COUNT(*) AS count FROM time_goal_buckets WHERE time_goal_id = $1 GROUP BY time_bucket_id ORDER BY time_bucket_id",
				[goalId],
			);
			expect(links).toEqual([
				{ time_bucket_id: bucketId, count: "1" },
				{ time_bucket_id: otherBucketId, count: "1" },
			]);

			// The deterministic defaults: the first range written and the last override written.
			const ranges = await rows<{ minimum: string }>("SELECT minimum FROM time_goal_ranges WHERE time_goal_id = $1", [goalId]);
			expect(ranges).toEqual([{ minimum: "3600" }]);
			const overrides = await rows<{ id: number; reason: string }>("SELECT id, reason FROM time_goal_overrides WHERE time_goal_id = $1", [goalId]);
			expect(overrides).toEqual([{ id: laterOverride!.id, reason: "Concurrent save" }]);

			// What was dropped is in the log by id, never by the user's own text.
			// The factory linked the bucket once and two more copies were added.
			expect(warnings).toContain("Dropping 2 repeated goal bucket link(s)");
			expect(warnings).toContain(`Dropping goal ranges that repeat a day type, ids: ${laterRange!.id}`);
			expect(warnings).toContain(`Dropping goal overrides that repeat a day, ids: ${firstOverride}`);
			expect(warnings.join("\n")).not.toContain("First save");

			// The cache computed from the repeats is gone; the bystander's stays.
			expect(await rows("SELECT id FROM day_records WHERE id = $1", [affectedRecord])).toHaveLength(0);
			expect(await rows("SELECT id FROM day_record_goal_instances WHERE day_record_id = $1", [affectedRecord])).toHaveLength(0);
			expect(await rows("SELECT id FROM day_records WHERE id = $1", [bystanderRecord])).toHaveLength(1);

			// And the indexes the schema declares are back, unique.
			const indexes = await rows<{ indexname: string; indexdef: string }>(
				"SELECT indexname, indexdef FROM pg_indexes WHERE tablename IN ('time_goal_buckets', 'time_goal_ranges', 'time_goal_overrides') ORDER BY indexname",
			);
			expect(indexes.filter((index) => index.indexdef.startsWith("CREATE UNIQUE INDEX") && !index.indexname.endsWith("_pkey")).map((index) => index.indexname)).toEqual([
				"time_goal_buckets_time_goal_id_time_bucket_id_idx",
				"time_goal_overrides_time_goal_id_date_idx",
				"time_goal_ranges_time_goal_id_time_type_idx",
			]);
		}
		finally {
			await client.query("ROLLBACK");
			await client.end();
		}
	});

	it("migration 0028 blocks goal-table writes while it runs but lets reads through (review pass 2)", async () => {
		// The lock is taken by the migration's opening statements. A read from
		// an old instance has to proceed (a read that waited here could
		// deadlock with the migration), and a write has to wait, or it could
		// slip a new repeat in before the unique index is built.
		const user = await createUser();
		const bucketId = await createBucket(user.id);
		const goalId = await createGoal(user.id, { bucketIds: [] });
		const statements = (await readFile("drizzle/0028_goal_link_uniqueness.sql", "utf8")).split("--> statement-breakpoint");
		const migrating = await openSeparateConnection();
		const writer = await openSeparateConnection();

		try {
			await migrating.query("BEGIN");
			await migrating.query(statements[0]!);
			await migrating.query(statements[1]!);

			const read = await writer.query("SELECT COUNT(*) AS count FROM time_goal_buckets WHERE time_goal_id = $1", [goalId]);
			expect(read.rows).toEqual([{ count: "0" }]);

			await writer.query("SET lock_timeout = '200ms'");
			await expect(
				writer.query("INSERT INTO time_goal_buckets (time_goal_id, time_bucket_id) VALUES ($1, $2)", [goalId, bucketId]),
			).rejects.toMatchObject({ code: "55P03" });
		}
		finally {
			await migrating.query("ROLLBACK");
			await migrating.end();
			await writer.end();
		}
	});
});
