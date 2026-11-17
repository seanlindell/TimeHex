import { describe, it, expect } from "vitest";
import { getDb } from "~~/shared/db";
import { sql } from "drizzle-orm";
import { apiKeys, settings, timeBuckets, timeEntries, timeZones, users } from "~~/shared/db/schema";
import { expectDatabaseError, query } from "./helpers/database";
import { createBucket, createEntry, createUser, timezoneIdFor } from "./helpers/factories";

/**
 * The rules the database enforces on its own.
 *
 * Services validate their inputs, but the constraint is what holds when two
 * requests race past the same check, or when a code path forgets to run it. A
 * unit suite that mocks the repositories cannot tell whether these exist at
 * all — the migration could have dropped one and every mock would still say
 * yes.
 */
describe("database constraints", () => {
	describe("uniqueness", () => {
		it("rejects a second account with the same email", async () => {
			const user = await createUser();

			const error = await expectDatabaseError(async () =>
				getDb().insert(users).values({ username: "duplicate", email: user.email }),
			);

			expect(error.code).toBe("23505");
		});

		it("rejects a second account claiming the same Google id", async () => {
			const googleId = `google-${Date.now()}`;
			await createUser({ googleId });

			// `UserRepository.tryClaimGoogleId` leans on this: two requests can
			// both read a null `google_id` and both try to write it, and the
			// constraint is what turns the loser into a linking conflict rather
			// than two accounts sharing one identity.
			const error = await expectDatabaseError(async () =>
				getDb().insert(users).values({ username: "second", email: `second-${googleId}@integration.test`, google_id: googleId }),
			);

			expect(error.code).toBe("23505");
		});

		it("rejects a second account claiming the same Apple id", async () => {
			const appleId = `apple-${Date.now()}`;
			await createUser({ appleId });

			const error = await expectDatabaseError(async () =>
				getDb().insert(users).values({ username: "second", email: `second-${appleId}@integration.test`, apple_id: appleId }),
			);

			expect(error.code).toBe("23505");
		});

		it("still allows many accounts with no OAuth identity at all", async () => {
			// A unique index treats nulls as distinct. If it did not, the second
			// password-only signup on a fresh instance would fail.
			const first = await createUser();
			const second = await createUser();

			const rows = await query<{ count: string }>(
				sql`SELECT COUNT(*) AS count FROM users WHERE id IN (${first.id}, ${second.id}) AND google_id IS NULL AND apple_id IS NULL`,
			);

			expect(Number(rows[0]!.count)).toBe(2);
		});

		it("rejects a duplicate API key hash", async () => {
			const user = await createUser();
			const keyHash = `hash-${Date.now()}`;

			await getDb()
				.insert(apiKeys)
				.values({ user_id: user.id, key_hash: keyHash, name: "first", created_at: 0 });

			const error = await expectDatabaseError(async () =>
				getDb()
					.insert(apiKeys)
					.values({ user_id: user.id, key_hash: keyHash, name: "second", created_at: 0 }),
			);

			expect(error.code).toBe("23505");
		});

		it("rejects a duplicate time zone name", async () => {
			const error = await expectDatabaseError(async () =>
				getDb().insert(timeZones).values({ name: "America/New_York" }),
			);

			expect(error.code).toBe("23505");
		});
	});

	describe("foreign keys", () => {
		it("refuses an entry pointing at a bucket that does not exist", async () => {
			const user = await createUser();

			const error = await expectDatabaseError(async () =>
				getDb()
					.insert(timeEntries)
					.values({ user_id: user.id, time_bucket_id: 2_000_000_000, start_time: 0, end_time: 1 }),
			);

			expect(error.code).toBe("23503");
		});

		it("refuses settings pointing at a time zone that does not exist", async () => {
			const user = await createUser();

			const error = await expectDatabaseError(async () =>
				getDb().insert(settings).values({ user_id: user.id, timezone_id: 2_000_000_000 }),
			);

			expect(error.code).toBe("23503");
		});

		it("refuses to delete a user while their rows still reference them", async () => {
			// This is why `UserService.deleteAccount` deletes children before
			// parents, in one transaction. Getting the order wrong does not
			// leave orphans — it fails outright, here.
			const user = await createUser();
			await createBucket(user.id);

			const error = await expectDatabaseError(async () =>
				getDb().execute(sql`DELETE FROM users WHERE id = ${user.id}`),
			);

			expect(error.code).toBe("23503");
		});
	});

	describe("column rules", () => {
		// A comp has a grant date and a reason, and an end only alongside them,
		// later than the grant: anything else is a half-written comp that the
		// entitlement check would read one way or the other by accident.
		it("refuses a complimentary plan without a grant date or a reason", async () => {
			const user = await createUser();

			for (const assignment of [
				sql`complimentary_reason = 'x'`,
				sql`complimentary_since = 1000`,
				sql`complimentary_until = 2000`,
				sql`complimentary_until = 2000, complimentary_reason = 'x'`,
			]) {
				const error = await expectDatabaseError(async () =>
					getDb().execute(sql`UPDATE users SET ${assignment} WHERE id = ${user.id}`),
				);
				expect(error.code).toBe("23514");
			}
		});

		it("refuses a complimentary plan that ends before it starts", async () => {
			const user = await createUser();

			const error = await expectDatabaseError(async () =>
				getDb().execute(
					sql`UPDATE users SET complimentary_since = 2000, complimentary_until = 2000, complimentary_reason = 'x' WHERE id = ${user.id}`,
				),
			);

			expect(error.code).toBe("23514");
		});

		it("accepts a complete complimentary plan, with or without an end", async () => {
			const user = await createUser();

			await getDb().execute(sql`UPDATE users SET complimentary_since = 1000, complimentary_until = 2000, complimentary_reason = 'x' WHERE id = ${user.id}`);
			await getDb().execute(sql`UPDATE users SET complimentary_until = NULL WHERE id = ${user.id}`);
		});

		it("refuses an entry with no end time", async () => {
			const user = await createUser();
			const bucketId = await createBucket(user.id);

			const error = await expectDatabaseError(async () =>
				getDb().execute(
					sql`INSERT INTO time_entries (user_id, time_bucket_id, start_time) VALUES (${user.id}, ${bucketId}, 0)`,
				),
			);

			expect(error.code).toBe("23502");
		});

		// A duration is `end_time - start_time` everywhere it is summed, so a
		// reversed or empty row silently subtracts from bucket totals and goal
		// percentages. The services refuse these on every write path; the check
		// constraint is what stops one arriving by any other route.
		it("refuses an entry whose start is after its end", async () => {
			const user = await createUser();
			const bucketId = await createBucket(user.id);

			const error = await expectDatabaseError(async () =>
				getDb().execute(
					sql`INSERT INTO time_entries (user_id, time_bucket_id, start_time, end_time) VALUES (${user.id}, ${bucketId}, 2000, 1000)`,
				),
			);

			expect(error.code).toBe("23514");
		});

		it("refuses a zero-length entry", async () => {
			const user = await createUser();
			const bucketId = await createBucket(user.id);

			const error = await expectDatabaseError(async () =>
				getDb().execute(
					sql`INSERT INTO time_entries (user_id, time_bucket_id, start_time, end_time) VALUES (${user.id}, ${bucketId}, 1000, 1000)`,
				),
			);

			expect(error.code).toBe("23514");
		});

		it("refuses to update a valid entry into a reversed one", async () => {
			const user = await createUser();
			const bucketId = await createBucket(user.id);
			const entryId = await createEntry(user.id, { bucketId, startTime: 1000, endTime: 2000 });

			const error = await expectDatabaseError(async () =>
				getDb().execute(sql`UPDATE time_entries SET end_time = 500 WHERE id = ${entryId}`),
			);

			expect(error.code).toBe("23514");
		});

		it("refuses a value outside the entry split enum", async () => {
			const user = await createUser();
			const timezoneId = await timezoneIdFor("Europe/London");

			const error = await expectDatabaseError(async () =>
				getDb().execute(
					sql`INSERT INTO settings (user_id, timezone_id, entry_fill_type) VALUES (${user.id}, ${timezoneId}, 'midnight')`,
				),
			);

			expect(error.code).toBe("22P02");
		});

		it("refuses a bucket name longer than the column", async () => {
			// Nothing in `BucketService` checks the length, so this is the only
			// thing between a 300-character name and a truncated one.
			const user = await createUser();

			const error = await expectDatabaseError(async () =>
				getDb()
					.insert(timeBuckets)
					.values({ name: "n".repeat(256), code: "long", color: "#ffffff", user_id: user.id }),
			);

			expect(error.code).toBe("22001");
		});

		it("stores a colour string as written, without normalising it", async () => {
			// `isHexColor` in the service is the whole colour check: the column
			// is a plain varchar, so a value that gets past the service reaches
			// a stylesheet exactly as typed.
			const user = await createUser();
			const bucketId = await createBucket(user.id, { color: "#AbCdEf" });

			const rows = await query<{ color: string }>(sql`SELECT color FROM time_buckets WHERE id = ${bucketId}`);

			expect(rows[0]!.color).toBe("#AbCdEf");
		});
	});
});
