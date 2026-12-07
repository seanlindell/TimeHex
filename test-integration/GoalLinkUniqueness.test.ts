import { readFile } from "node:fs/promises";
import { DateTime } from "luxon";
import { describe, expect, it } from "vitest";
import { getDb } from "~~/shared/db";
import { timeGoalBuckets, timeGoalRanges } from "~~/shared/db/schema";
import { resolve } from "./helpers/container";
import { expectDatabaseError, openSeparateConnection, waitForBlockedStatement } from "./helpers/database";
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
 * for each goal version (migration 0032). The services refuse or collapse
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

	it("migration 0032 removes existing repeats, keeps a deterministic row of each, and clears the affected caches", async () => {
		// A database migrated from empty never holds a repeat, so this puts the
		// pre-0032 indexes back on a separate connection, writes the repeats an old
		// deployment can hold, runs 0032 over them, and rolls the whole thing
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

		const migration = await readFile("drizzle/0032_goal_link_uniqueness.sql", "utf8");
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

			// The account's cache lock is held until the migration commits, so a
			// day read cannot publish a cache row between the sweep's child and
			// parent deletes (review pass 3).
			const reader = await openSeparateConnection();
			try {
				await reader.query("BEGIN");
				await reader.query("SET LOCAL lock_timeout = '200ms'");
				await expect(reader.query("SELECT pg_advisory_xact_lock(1145133394, $1)", [user.id])).rejects.toMatchObject({ code: "55P03" });
			}
			finally {
				await reader.query("ROLLBACK");
				await reader.end();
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

	it("migration 0032 blocks goal-table writes while it runs but lets reads through (review pass 2)", async () => {
		// The lock is taken by the migration's opening statements. A read from
		// an old instance has to proceed (a read that waited here could
		// deadlock with the migration), and a write has to wait, or it could
		// slip a new repeat in before the unique index is built.
		const user = await createUser();
		const bucketId = await createBucket(user.id);
		const goalId = await createGoal(user.id, { bucketIds: [] });
		const statements = (await readFile("drizzle/0032_goal_link_uniqueness.sql", "utf8")).split("--> statement-breakpoint");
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

	it("migration 0032 waits for a request holding an affected account's cache lock instead of deadlocking with it (review pass 3)", async () => {
		// An old instance's request takes the account's cache lock, then writes
		// an override. If the migration locked the goal tables first and then
		// waited for that cache lock, each would wait on the other. It takes the
		// cache lock first, so the request finishes and the migration follows.
		//
		// The pre-0032 indexes and a repeat are committed here (the migration has
		// to run on its own connection while the request holds the lock), and
		// the migration commits too, which leaves the schema the chain built.
		const user = await createUser();
		const bucketId = await createBucket(user.id);
		const goalId = await createGoal(user.id, { bucketIds: [bucketId] });
		const statements = (await readFile("drizzle/0032_goal_link_uniqueness.sql", "utf8")).split("--> statement-breakpoint");
		const setup = await openSeparateConnection();
		const migrating = await openSeparateConnection();
		const request = await openSeparateConnection();
		let migrated = false;

		try {
			await setup.query(`
				DROP INDEX time_goal_buckets_time_goal_id_time_bucket_id_idx;
				DROP INDEX time_goal_ranges_time_goal_id_time_type_idx;
				DROP INDEX time_goal_overrides_time_goal_id_date_idx;
				CREATE INDEX time_goal_buckets_time_goal_id_idx ON time_goal_buckets (time_goal_id);
				CREATE INDEX time_goal_ranges_time_goal_id_idx ON time_goal_ranges (time_goal_id);
				CREATE INDEX time_goal_overrides_time_goal_id_date_idx ON time_goal_overrides (time_goal_id, date);
			`);
			await setup.query("INSERT INTO time_goal_buckets (time_goal_id, time_bucket_id) VALUES ($1, $2)", [goalId, bucketId]);

			await request.query("BEGIN");
			await request.query("SELECT pg_advisory_xact_lock(1145133394, $1)", [user.id]);

			await migrating.query("BEGIN");
			const migration = (async () => {
				for (const statement of statements) await migrating.query(statement);
				await migrating.query("COMMIT");
				migrated = true;
			})();
			await waitForBlockedStatement("pg_advisory_xact_lock");

			await request.query("INSERT INTO time_goal_overrides (time_goal_id, date, reason) VALUES ($1, '2024-07-01', 'during the upgrade')", [goalId]);
			await request.query("COMMIT");
			await migration;

			const links = await setup.query("SELECT COUNT(*) AS count FROM time_goal_buckets WHERE time_goal_id = $1", [goalId]);
			expect(links.rows).toEqual([{ count: "1" }]);
			const overrides = await setup.query("SELECT reason FROM time_goal_overrides WHERE time_goal_id = $1", [goalId]);
			expect(overrides.rows).toEqual([{ reason: "during the upgrade" }]);
		}
		finally {
			await request.query("ROLLBACK").catch(() => {});
			if (!migrated) {
				// Put the schema back however the test failed.
				await migrating.query("ROLLBACK").catch(() => {});
				await setup.query(`
					DELETE FROM time_goal_buckets WHERE time_goal_id = ${goalId} AND id NOT IN (SELECT MIN(id) FROM time_goal_buckets WHERE time_goal_id = ${goalId});
					DROP INDEX IF EXISTS time_goal_buckets_time_goal_id_idx;
					DROP INDEX IF EXISTS time_goal_ranges_time_goal_id_idx;
					DROP INDEX IF EXISTS time_goal_overrides_time_goal_id_date_idx;
					CREATE UNIQUE INDEX IF NOT EXISTS time_goal_buckets_time_goal_id_time_bucket_id_idx ON time_goal_buckets (time_goal_id, time_bucket_id);
					CREATE UNIQUE INDEX IF NOT EXISTS time_goal_ranges_time_goal_id_time_type_idx ON time_goal_ranges (time_goal_id, time_type);
					CREATE UNIQUE INDEX IF NOT EXISTS time_goal_overrides_time_goal_id_date_idx ON time_goal_overrides (time_goal_id, date);
				`);
			}
			await Promise.all([setup.end(), migrating.end(), request.end()]);
		}
	});

	it("migration 0032 stops instead of waiting when a repeat appears for a new account while it runs (review pass 4)", async () => {
		// The migration waits for account A's cache lock. Meanwhile an old
		// instance writes a repeat for account B, which was clean at the first
		// scan, and a request for B takes B's cache lock and next needs the
		// goal tables. Once A is released the migration locks the goal tables
		// and finds B in its second scan. Waiting for B's lock there would
		// deadlock with that request, so it must fail at once with the message.
		const userA = await createUser();
		const bucketA = await createBucket(userA.id);
		const goalA = await createGoal(userA.id, { bucketIds: [bucketA] });
		const userB = await createUser();
		const bucketB = await createBucket(userB.id);
		const goalB = await createGoal(userB.id, { bucketIds: [bucketB] });
		const statements = (await readFile("drizzle/0032_goal_link_uniqueness.sql", "utf8")).split("--> statement-breakpoint");
		const setup = await openSeparateConnection();
		const migrating = await openSeparateConnection();
		const holdingA = await openSeparateConnection();
		const holdingB = await openSeparateConnection();

		try {
			await setup.query(`
				DROP INDEX time_goal_buckets_time_goal_id_time_bucket_id_idx;
				DROP INDEX time_goal_ranges_time_goal_id_time_type_idx;
				DROP INDEX time_goal_overrides_time_goal_id_date_idx;
				CREATE INDEX time_goal_buckets_time_goal_id_idx ON time_goal_buckets (time_goal_id);
				CREATE INDEX time_goal_ranges_time_goal_id_idx ON time_goal_ranges (time_goal_id);
				CREATE INDEX time_goal_overrides_time_goal_id_date_idx ON time_goal_overrides (time_goal_id, date);
			`);
			await setup.query("INSERT INTO time_goal_buckets (time_goal_id, time_bucket_id) VALUES ($1, $2)", [goalA, bucketA]);

			await holdingA.query("BEGIN");
			await holdingA.query("SELECT pg_advisory_xact_lock(1145133394, $1)", [userA.id]);

			await migrating.query("BEGIN");
			const migration = (async () => {
				for (const statement of statements) await migrating.query(statement);
			})();
			await waitForBlockedStatement("pg_advisory_xact_lock");

			// B gets its repeat and its lock while the migration waits on A.
			await setup.query("INSERT INTO time_goal_buckets (time_goal_id, time_bucket_id) VALUES ($1, $2)", [goalB, bucketB]);
			await holdingB.query("BEGIN");
			await holdingB.query("SELECT pg_advisory_xact_lock(1145133394, $1)", [userB.id]);

			await holdingA.query("COMMIT");
			await expect(migration).rejects.toThrow("Stop instances of the previous release");
		}
		finally {
			await holdingA.query("ROLLBACK").catch(() => {});
			await holdingB.query("ROLLBACK").catch(() => {});
			await migrating.query("ROLLBACK").catch(() => {});
			// Put the schema back as the chain built it.
			await setup.query(`
				DELETE FROM time_goal_buckets WHERE time_goal_id IN (${goalA}, ${goalB})
					AND id NOT IN (SELECT MIN(id) FROM time_goal_buckets WHERE time_goal_id IN (${goalA}, ${goalB}) GROUP BY time_goal_id, time_bucket_id);
				DROP INDEX IF EXISTS time_goal_buckets_time_goal_id_idx;
				DROP INDEX IF EXISTS time_goal_ranges_time_goal_id_idx;
				DROP INDEX IF EXISTS time_goal_overrides_time_goal_id_date_idx;
				CREATE UNIQUE INDEX IF NOT EXISTS time_goal_buckets_time_goal_id_time_bucket_id_idx ON time_goal_buckets (time_goal_id, time_bucket_id);
				CREATE UNIQUE INDEX IF NOT EXISTS time_goal_ranges_time_goal_id_time_type_idx ON time_goal_ranges (time_goal_id, time_type);
				CREATE UNIQUE INDEX IF NOT EXISTS time_goal_overrides_time_goal_id_date_idx ON time_goal_overrides (time_goal_id, date);
			`);
			await Promise.all([setup.end(), migrating.end(), holdingA.end(), holdingB.end()]);
		}
	});
});

