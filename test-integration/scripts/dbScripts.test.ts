import { readFileSync } from "node:fs";
import { describe, it, expect, afterEach, beforeEach } from "vitest";
import { sql } from "drizzle-orm";
import type pg from "pg";
import { auditCatalog, describeViolationCount } from "~~/shared/db/catalogAudit";
import { countRows, openSeparateConnection } from "../helpers/database";
import { createBucket, createGoal, createGoalOverride, createTag, createUser, type TestUser } from "../helpers/factories";

/**
 * The maintenance scripts against real tables (#289, DAT-15): `seed.sql`'s
 * guard, which keeps it off an account that already has catalog rows, and the
 * goal-override checks `pnpm db:audit` gained.
 */
describe("db scripts", () => {
	let client: pg.Client;
	let user: TestUser;

	beforeEach(async () => {
		client = await openSeparateConnection();
		user = await createUser({ timezone: "America/New_York" });
	});

	afterEach(async () => {
		await client.end();
	});

	describe("seed.sql", () => {
		const seedSql = readFileSync(new URL("../../shared/db/seed.sql", import.meta.url), "utf8");

		/** What `pnpm db:seed` does, without its account lookup. */
		async function seed(userId: number): Promise<void> {
			await client.query("BEGIN");
			try {
				await client.query("SELECT set_config('timehex.seed_user_id', $1, true)", [String(userId)]);
				await client.query("SELECT set_config('timehex.seed_days', '3', true)");
				await client.query(seedSql);
				await client.query("COMMIT");
			} catch (error) {
				await client.query("ROLLBACK");
				throw error;
			}
		}

		it("seeds a fresh account", async () => {
			await seed(user.id);

			expect(await countRows(sql`SELECT COUNT(*) FROM tags WHERE user_id = ${user.id}`)).toBe(4);
			expect(await countRows(sql`SELECT COUNT(*) FROM time_goals WHERE user_id = ${user.id}`)).toBe(3);
		});

		it("refuses an account that already has a tag under one of its codes", async () => {
			await createTag(user.id, { code: "DEEP" });

			await expect(seed(user.id)).rejects.toThrow("already has buckets, tags or goals");
			expect(await countRows(sql`SELECT COUNT(*) FROM time_entries WHERE user_id = ${user.id}`)).toBe(0);
		});

		it("refuses an account that already has a goal, and leaves the goal alone", async () => {
			const goalId = await createGoal(user.id, { bucketIds: [] });

			await expect(seed(user.id)).rejects.toThrow("already has buckets, tags or goals");
			expect(await countRows(sql`SELECT COUNT(*) FROM time_goal_periods WHERE time_goal_id = ${goalId}`)).toBe(1);
		});
	});

	describe("db:audit", () => {
		it("reports goal overrides that break the override rules", async () => {
			const goalId = await createGoal(user.id, { bucketIds: [await createBucket(user.id)] });
			const inverted = await createGoalOverride(goalId, { date: "2026-01-01", minimum: 7200, maximum: 3600 });
			const negative = await createGoalOverride(goalId, { date: "2026-01-02", minimum: -60, maximum: null, reason: " " });
			await createGoalOverride(goalId, { date: "2026-01-03", minimum: 0, maximum: 3600 });

			const mine = (await auditCatalog(client)).filter((violation) => violation.userId === user.id && violation.table === "time_goal_overrides");

			expect(mine.map((violation) => [violation.table, violation.id, violation.problem])).toEqual([
				["time_goal_overrides", inverted, "Minimum exceeds maximum."],
				["time_goal_overrides", negative, "Minimum is negative."],
				["time_goal_overrides", negative, "Reason is blank."],
			]);
			expect(describeViolationCount(mine)).toBe("3 violation(s) in 2 row(s)");
		});
	});
});
