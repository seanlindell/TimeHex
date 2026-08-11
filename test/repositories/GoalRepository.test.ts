import { describe, it, expect, beforeEach, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";

/**
 * Repository queries are normally exercised through the service tests, which
 * mock the repository away. The one thing that cannot be checked that way is the
 * shape of a query's WHERE clause — and `endGoalPeriods` is only safe *because*
 * of its clause: without the "open periods only" guard it moves the end time of
 * already-closed goal versions forward, which rewrites what past days report
 * against (see the duplicate-active-goals bug). So this file stubs `getDb()`,
 * captures the clause each query builds, and renders it back to SQL.
 */
let capturedWhere: SQL | undefined;

vi.mock("~~/shared/db", () => ({
	getDb: () => ({
		update: () => ({
			set: () => ({
				where: (condition: SQL) => {
					capturedWhere = condition;
					// One row closed, so the caller's "did I claim it?" check passes.
					return { returning: () => Promise.resolve([{ id: 1 }]) };
				},
			}),
		}),
	}),
}));

const { GoalRepository } = await import("~~/app/utils/server/repositories/GoalRepository");

/** The captured clause as SQL text, e.g. `("t"."a" = $1 and "t"."b" is null)`. */
function capturedSql(): string {
	expect(capturedWhere).toBeDefined();
	return new PgDialect().sqlToQuery(capturedWhere!).sql;
}

describe("GoalRepository", () => {
	let repository: InstanceType<typeof GoalRepository>;

	beforeEach(() => {
		capturedWhere = undefined;
		repository = new GoalRepository();
	});

	describe("endGoalPeriods", () => {
		it("only closes periods that are still open", async () => {
			await repository.endGoalPeriods(1, 1_700_000_000);

			const sql = capturedSql();
			expect(sql).toContain(`"time_goal_id" = `);
			expect(sql).toContain(`"end_time" is null`);
		});

		it("reports how many periods it closed, so callers can treat it as a claim", async () => {
			expect(await repository.endGoalPeriods(1, 1_700_000_000)).toBe(1);
		});
	});
});
