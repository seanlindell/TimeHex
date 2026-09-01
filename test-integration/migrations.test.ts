import { readdir } from "node:fs/promises";
import { describe, it, expect, vi } from "vitest";
import { getTableName, is, sql } from "drizzle-orm";
import { PgTable } from "drizzle-orm/pg-core";
import * as schema from "~~/shared/db/schema";
import { createMigrationConnection, runMigrations } from "~~/shared/db/migrate";
import { countRows, enumLabels, listIndexes, listTables, query } from "./helpers/database";

/**
 * The database this file inspects was empty a moment ago: the run created it
 * and `runMigrations()` applied `0000_baseline.sql` and everything after it,
 * which is the same thing `server/plugins/00.migrate.ts` does on boot. So these
 * assertions are about migration-up from nothing — the path a fresh deployment
 * and every scratch database take, and the one no unit test can reach.
 */
describe("migrations", () => {
	it("creates every table the Drizzle schema declares", async () => {
		const declared = Object.values(schema)
			.filter((value) => is(value, PgTable))
			.map((table) => getTableName(table))
			.sort();

		const actual = await listTables();

		expect(declared.length).toBeGreaterThan(0);
		expect(actual).toEqual(expect.arrayContaining(declared));
	});

	it("records one applied migration per file in drizzle/", async () => {
		const files = (await readdir("drizzle")).filter((file) => file.endsWith(".sql"));

		const applied = await countRows(sql`SELECT COUNT(*) AS count FROM drizzle.__drizzle_migrations`);

		expect(applied).toBe(files.length);
	});

	it("is a no-op when it runs again", async () => {
		const before = await countRows(sql`SELECT COUNT(*) AS count FROM drizzle.__drizzle_migrations`);

		// Boots race each other in production — two instances of the app come up
		// together and both call this. The advisory lock in `runMigrations` is
		// what makes the second one find nothing left to do.
		await Promise.all([runMigrations(), runMigrations()]);

		expect(await countRows(sql`SELECT COUNT(*) AS count FROM drizzle.__drizzle_migrations`)).toBe(before);
	});

	it("repeats what the server says while migrating", async () => {
		// A migration that has to clean data up before it can add a constraint
		// reports what it removed with `RAISE WARNING` — 0014 names every
		// duplicate flow it drops. node-postgres discards those unless
		// something is listening on the connection that raised them, so
		// without this wiring the only record of a deleted timer is gone.
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		const client = createMigrationConnection();
		await client.connect();

		try {
			await client.query("DO $$ BEGIN RAISE WARNING 'dropping something worth knowing about'; END $$");
			// The notice arrives on its own event, not with the query result.
			await client.query("SELECT 1");

			expect(warn).toHaveBeenCalledWith(expect.stringContaining("dropping something worth knowing about"));
		}
		finally {
			await client.end();
			warn.mockRestore();
		}
	});

	it("seeds the time zone reference table", async () => {
		// `settings.timezone_id` is a foreign key into this table, so signup
		// fails outright on a database where migration 0010 did not run.
		const zones = await query<{ id: number; name: string }>(sql`SELECT id, name FROM time_zones ORDER BY id`);
		const names = zones.map((zone) => zone.name);

		expect(names.length).toBeGreaterThan(300);
		// The app's fallback zone. Without a row for it, `DEFAULT_TIMEZONE_NAME`
		// names something the settings foreign key cannot point at.
		expect(names).toContain("America/New_York");
		expect(names).toContain("Europe/London");
		expect(names).toContain("Asia/Tokyo");
		expect(new Set(names).size).toBe(names.length);

		// New zones go on the end of the seed list so that ids already assigned
		// in existing deployments do not shift underneath their settings rows.
		expect(names.at(-1)).toBe("America/Coyhaique");
	});

	it("makes time zone names unique", async () => {
		// Migration 0011. `getTimezoneByName` is how the app looks a zone up, so
		// a duplicate would make that lookup ambiguous rather than merely untidy.
		const indexes = await listIndexes("time_zones");

		expect(indexes.some((index) => index.includes("name"))).toBe(true);
	});

	it("indexes entries by user and end time", async () => {
		// Migration 0012. Nearly every read of this table is "one user's
		// entries, by end time"; without the index each one is a sequential scan
		// of every user's entries.
		expect(await listIndexes("time_entries")).toContain("time_entries_user_id_end_time_idx");
	});

	it("allows an account only one running flow", async () => {
		// Migration 0014. Two starts arriving together both saw no flow and both
		// inserted one, and the loser's row was then unreachable — this is the
		// constraint that refuses it, since there is no row to lock beforehand.
		expect(await listIndexes("time_flows")).toContain("time_flows_user_id_unique");
	});

	it("creates the enum types with the labels the app switches on", async () => {
		expect(await enumLabels("entry_split_type")).toEqual(["end_time", "start_time", "split_time"]);
		expect(await enumLabels("percentage_calculation_type")).toEqual(["weight_per_goal", "weight_per_minute"]);
		expect(await enumLabels("api_key_permission")).toEqual(["read_only", "edit"]);
		expect(await enumLabels("goal_time_type")).toEqual([
			"all_days",
			"monday",
			"tuesday",
			"wednesday",
			"thursday",
			"friday",
			"saturday",
			"sunday",
			"weekdays",
			"weekends",
		]);
	});

	it("creates the rate limiter's storage table with the columns the library expects", async () => {
		// `RateLimiterPostgres` is told `tableCreated: true` and reads this table
		// directly, so the migration — not the library — has to get it right.
		const columns = await query<{ column_name: string; data_type: string }>(
			sql`SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'rate_limits' ORDER BY column_name`,
		);

		expect(columns.map((column) => column.column_name)).toEqual(["expire", "key", "points"]);
	});
});
