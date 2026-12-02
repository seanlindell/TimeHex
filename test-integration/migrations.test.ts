import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, expect, vi } from "vitest";
import { getTableName, is, sql } from "drizzle-orm";
import { PgTable, getTableConfig } from "drizzle-orm/pg-core";
import * as schema from "~~/shared/db/schema";
import { runMigrations } from "~~/shared/db/migrator";
import { getDb } from "~~/shared/db";
import { countRows, enumLabels, listIndexes, listTables, query } from "./helpers/database";
import { createBucket, createDayRecord, createGoal, createTag, createUser } from "./helpers/factories";

/**
 * The database this file inspects was empty a moment ago: the run created it
 * and `runMigrations()` (LS Layerbase's PostgreSQL migrator) applied `0000_baseline.sql` and everything after it,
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
		//
		// A one-migration folder dated far in the future, so drizzle applies it
		// on top of the real chain; its row is removed again afterwards, so the
		// count above stays one per file in drizzle/.
		const when = 4_102_444_800_000; // 2100-01-01
		const folder = await mkdtemp(join(tmpdir(), "timehex-notice-"));
		await mkdir(join(folder, "meta"));
		await writeFile(
			join(folder, "meta", "_journal.json"),
			JSON.stringify({
				version: "7",
				dialect: "postgresql",
				entries: [{ idx: 0, version: "7", when, tag: "0000_notice", breakpoints: true }],
			}),
		);
		await writeFile(
			join(folder, "0000_notice.sql"),
			"DO $$ BEGIN RAISE WARNING 'dropping something worth knowing about'; END $$;",
		);
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

		try {
			await runMigrations(folder);

			expect(warn).toHaveBeenCalledWith(expect.stringContaining("dropping something worth knowing about"));
		}
		finally {
			warn.mockRestore();
			await getDb().execute(sql`DELETE FROM drizzle.__drizzle_migrations WHERE created_at = ${when}`);
			await rm(folder, { recursive: true, force: true });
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
		expect(names).toEqual(expect.arrayContaining([
			...Intl.supportedValuesOf("timeZone"),
			"Asia/Kolkata", "Europe/Kyiv", "Asia/Ho_Chi_Minh", "Asia/Kathmandu", "UTC",
			"Africa/Asmara", "America/Atikokan", "Pacific/Chuuk", "Pacific/Pohnpei", "GMT",
		]));
		expect(new Set(names).size).toBe(names.length);

		// New zones go on the end of the seed list so that ids already assigned
		// in existing deployments do not shift underneath their settings rows.
		expect(zones.find((zone) => zone.name === "America/Coyhaique")?.id).toBe(430);
		expect(zones.find((zone) => zone.name === "Asia/Kolkata")?.id).toBeGreaterThan(430);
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

	it("creates every index the Drizzle schema declares", async () => {
		// Migrations 0012, 0015, 0016 and 0018. Postgres does not index foreign
		// keys on its own, so each `WHERE user_id = ?` in the repositories is a
		// scan of every account's rows until the schema says otherwise. An
		// index declared in the schema but missing from the chain would go
		// unnoticed: the query still answers, only slower as the table grows.
		const declared = Object.values(schema)
			.filter((value) => is(value, PgTable))
			.flatMap((table) => {
				const config = getTableConfig(table);
				return config.indexes.map((index) => ({ table: config.name, index: index.config.name }));
			});

		expect(declared.length).toBeGreaterThan(0);

		for (const { table, index } of declared) {
			// Drizzle lets an index go unnamed and invents one at generate time;
			// this schema names them all, so an unnamed one is itself a finding.
			expect(index, `an index on ${table} has no name`).toBeDefined();
			expect(await listIndexes(table), `${table} is missing ${index}`).toContain(index);
		}
	});

	it("requires a time entry to run forwards", async () => {
		// Migration 0017. A duration is `end_time - start_time` everywhere it is
		// summed, so a reversed or empty row subtracts from totals rather than
		// failing loudly.
		const constraints = await query<{ conname: string }>(
			sql`SELECT conname FROM pg_constraint WHERE conrelid = 'time_entries'::regclass AND contype = 'c'`,
		);

		expect(constraints.map((row) => row.conname)).toContain("time_entries_start_before_end");
	});

	it("repairs the entries an existing deployment already has before adding that constraint", async () => {
		// The rows this cleans up are exactly the ones the constraint would
		// choke on, so a deployment carrying one could not boot without it.
		// Replayed here against real violations, which a database migrated from
		// empty never contains: drop the constraint, put the bad rows back, and
		// run the migration's own statements over them.
		const user = await createUser();
		const bucketId = await createBucket(user.id);
		const tagId = await createTag(user.id);
		const goalId = await createGoal(user.id, { bucketIds: [bucketId] });

		// A cached report for the account, computed while the broken row was
		// still in place. `day_records` is only recomputed when its percentage
		// is missing, so repairing the entry underneath it has to drop the row.
		const dayRecordId = await createDayRecord(user.id, { date: "2026-06-10", goalId, duration: 900 });

		// A second account's cache, to show the invalidation is scoped.
		const bystander = await createUser();
		const bystanderRecordId = await createDayRecord(bystander.id, { date: "2026-06-10" });

		await getDb().execute(sql`ALTER TABLE time_entries DROP CONSTRAINT time_entries_start_before_end`);

		try {
			const [reversed] = await query<{ id: number }>(
				sql`INSERT INTO time_entries (user_id, time_bucket_id, start_time, end_time) VALUES (${user.id}, ${bucketId}, 2000, 1000) RETURNING id`,
			);
			const [empty] = await query<{ id: number }>(
				sql`INSERT INTO time_entries (user_id, time_bucket_id, start_time, end_time) VALUES (${user.id}, ${bucketId}, 3000, 3000) RETURNING id`,
			);
			const [valid] = await query<{ id: number }>(
				sql`INSERT INTO time_entries (user_id, time_bucket_id, start_time, end_time) VALUES (${user.id}, ${bucketId}, 4000, 5000) RETURNING id`,
			);
			await getDb().execute(
				sql`INSERT INTO entry_tags (entry_id, tag_id) VALUES (${empty!.id}, ${tagId})`,
			);

			const migration = await readFile("drizzle/0017_entry_start_before_end.sql", "utf8");
			for (const statement of migration.split("--> statement-breakpoint")) {
				await getDb().execute(sql.raw(statement));
			}

			// Turned the right way round, keeping the stretch of time it tracked.
			const repaired = await query<{ start_time: string; end_time: string }>(
				sql`SELECT start_time, end_time FROM time_entries WHERE id = ${reversed!.id}`,
			);
			expect(repaired).toHaveLength(1);
			expect(Number(repaired[0]!.start_time)).toBe(1000);
			expect(Number(repaired[0]!.end_time)).toBe(2000);

			// No time to preserve, so it goes — and takes its tag link with it,
			// which would otherwise be left pointing at nothing.
			expect(await countRows(sql`SELECT COUNT(*) AS count FROM time_entries WHERE id = ${empty!.id}`)).toBe(0);
			expect(await countRows(sql`SELECT COUNT(*) AS count FROM entry_tags WHERE entry_id = ${empty!.id}`)).toBe(0);

			// The row that was already fine is untouched.
			expect(await countRows(sql`SELECT COUNT(*) AS count FROM time_entries WHERE id = ${valid!.id}`)).toBe(1);

			// The cache built on the broken duration is gone, so the next read
			// recomputes it rather than serving the old number for good.
			expect(await countRows(sql`SELECT COUNT(*) AS count FROM day_records WHERE id = ${dayRecordId}`)).toBe(0);
			expect(
				await countRows(sql`SELECT COUNT(*) AS count FROM day_record_goal_instances WHERE day_record_id = ${dayRecordId}`),
			).toBe(0);

			// An account that had no broken entries keeps its cache.
			expect(await countRows(sql`SELECT COUNT(*) AS count FROM day_records WHERE id = ${bystanderRecordId}`)).toBe(1);
		}
		finally {
			// Restore it however the assertions went, so the rest of the run
			// still has the constraint the schema declares.
			const present = await countRows(
				sql`SELECT COUNT(*) AS count FROM pg_constraint WHERE conrelid = 'time_entries'::regclass AND conname = 'time_entries_start_before_end'`,
			);
			if (present === 0) {
				await getDb().execute(
					sql`ALTER TABLE time_entries ADD CONSTRAINT time_entries_start_before_end CHECK (start_time < end_time)`,
				);
			}
		}
	});

	it("grandfathers the accounts a deployment already has onto an open-ended comp", async () => {
		// Migration 0022. A database migrated from empty has no accounts when
		// it runs, so replay its statement over accounts in each state.
		const none = await createUser();
		const openEnded = await createUser();
		const limited = await createUser();
		await getDb().execute(
			sql`UPDATE users SET complimentary_since = 1000, complimentary_reason = 'early friend' WHERE id = ${openEnded.id}`,
		);
		await getDb().execute(
			sql`UPDATE users SET complimentary_since = 1000, complimentary_until = 2000, complimentary_reason = 'support' WHERE id = ${limited.id}`,
		);
		const before = Date.now();

		const migration = await readFile("drizzle/0022_grandfather_existing_accounts.sql", "utf8");
		for (const statement of migration.split("--> statement-breakpoint")) {
			await getDb().execute(sql.raw(statement));
		}

		const rows = await query<{ id: number; complimentary_since: string; complimentary_until: string | null; complimentary_reason: string }>(
			sql`SELECT id, complimentary_since, complimentary_until, complimentary_reason FROM users WHERE id IN (${none.id}, ${openEnded.id}, ${limited.id})`,
		);
		const byId = new Map(rows.map((row) => [row.id, row]));

		for (const id of [none.id, limited.id]) {
			const row = byId.get(id)!;
			expect(row.complimentary_until).toBeNull();
			expect(row.complimentary_reason).toBe("Existing account at billing launch");
			expect(Number(row.complimentary_since)).toBeGreaterThanOrEqual(before - 1000);
		}
		// An open-ended comp keeps its own date and reason.
		expect(byId.get(openEnded.id)).toMatchObject({ complimentary_since: "1000", complimentary_until: null, complimentary_reason: "early friend" });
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
