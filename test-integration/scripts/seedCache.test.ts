import { readFile } from "node:fs/promises";
import { DateTime } from "luxon";
import { expect, it } from "vitest";
import { resolve } from "../helpers/container";
import { openSeparateConnection, waitForBlockedStatement } from "../helpers/database";
import { createUser } from "../helpers/factories";

it("serves the seeded score after a historical report races with seeding", async () => {
	const user = await createUser({ timezone: "Africa/Abidjan" });
	const seed = await readFile("shared/db/seed.sql", "utf8");
	const connection = await openSeparateConnection();
	const records = resolve("dayRecordService");
	let recordDay: DateTime;
	let report: Promise<unknown> | undefined;
	try {
		await connection.query("BEGIN");
		const { rows } = await connection.query<{ date: string }>(
			"SELECT ((now() AT TIME ZONE 'Etc/UTC')::date - 1)::text AS date",
		);
		recordDay = DateTime.fromISO(rows[0]!.date, { zone: "utc" });
		await connection.query("SELECT set_config('timehex.seed_user_id', $1, true)", [String(user.id)]);
		await connection.query("SELECT set_config('timehex.seed_days', '3', true)");
		await connection.query(seed);

		// The scratch account was empty when seeding started. A second
		// session can now log yesterday's first entry and open its report.
		// The seed has already cleared the cache but its goals aren't visible.
		report = (async () => {
			const created = await resolve("bucketService").createBucket(user.id, "Manual", "MAN", "#3366cc");
			expect(created.success).toBe(true);
			const [bucket] = await resolve("bucketService").getActiveBuckets(user.id);
			const endTime = recordDay.plus({ hours: 1 }).toSeconds();
			expect(await resolve("entryService").createEntry(user.id, {
				timeBucketId: bucket!.Id, startTime: endTime - 600, endTime, newTags: [],
			})).not.toBeNull();
			return await records.getDayRecord(user.id, recordDay);
		})();
		await waitForBlockedStatement("pg_advisory_xact_lock");
		await connection.query("COMMIT");
	} finally {
		await connection.end();
		await report;
	}

	const cached = await records.getDayRecord(user.id, recordDay);
	const refreshed = await records.getDayRecord(user.id, recordDay, true);
	expect(refreshed.totalPercentage).toBeGreaterThan(0);
	expect(cached.totalPercentage).toBeCloseTo(refreshed.totalPercentage!, 2);
});
