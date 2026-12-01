import { describe, it, expect, beforeEach, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";

/**
 * Repository queries are normally exercised through the service tests, which
 * mock the repository away. `getFirstEntryTimes` needs its own coverage for
 * two reasons the service tests cannot reach: it must be scoped to the user
 * (an unscoped MIN would leak one account's history into another's calendar),
 * and `MIN()` over a bigint column comes back from the driver as a string, so
 * the coercion is what keeps callers from comparing a number to "1700000000".
 */
let capturedWhere: SQL | undefined;
/** What each successive select returns: the earliest end, then the earliest start. */
let rows: { value: unknown }[][] = [];

vi.mock("~~/shared/db", () => ({
	getDb: () => ({
		select: (fields: Record<string, unknown>) => ({
			from: () => ({
				where: (condition: SQL) => {
					capturedWhere = condition;
					void fields;
					return Promise.resolve(rows.shift() ?? [{ value: null }]);
				},
			}),
		}),
	}),
}));

const { EntryRepository } = await import("~~/app/utils/server/repositories/EntryRepository");

/** The captured clause as SQL text, e.g. `"t"."user_id" = $1`. */
function capturedSql(): string {
	expect(capturedWhere).toBeDefined();
	return new PgDialect().sqlToQuery(capturedWhere!).sql;
}

describe("EntryRepository", () => {
	let repository: InstanceType<typeof EntryRepository>;

	beforeEach(() => {
		capturedWhere = undefined;
		rows = [];
		repository = new EntryRepository();
	});

	describe("getFirstEntryTimes", () => {
		it("scopes the aggregate to the user", async () => {
			rows = [[{ value: null }]];

			await repository.getFirstEntryTimes(7);

			expect(capturedSql()).toContain(`"user_id" = `);
		});

		it("coerces the driver's bigint string into a number", async () => {
			rows = [[{ value: "1700000000" }], [{ value: "1699990000" }]];

			expect(await repository.getFirstEntryTimes(7)).toEqual({ start: 1_699_990_000, end: 1_700_000_000 });
		});

		it("returns null for an account that has never logged an entry", async () => {
			rows = [[{ value: null }]];

			expect(await repository.getFirstEntryTimes(7)).toBeNull();
		});
	});
});
