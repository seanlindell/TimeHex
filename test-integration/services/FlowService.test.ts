import { describe, it, expect, beforeEach } from "vitest";
import { sql } from "drizzle-orm";
import { countRows, query, warmConnectionPool } from "../helpers/database";
import { resolve } from "../helpers/container";
import { createBucket, createFlow, createTag, createUser, type TestUser } from "../helpers/factories";

/**
 * The running timer, against a real database.
 *
 * Starting, replacing, splitting and stopping a flow each write to two or three
 * tables at once, so this is where "did the transaction actually commit
 * together?" is a question with an answer. It is also where the concurrency
 * class from the audit lives: every one of these transitions decides what to do
 * by reading the flow *before* opening its transaction, which is fine until two
 * requests read it at the same moment.
 */

const HOUR = 3600;

/** Rows in `time_flows` for this account. There is meant to be at most one. */
async function flowCount(userId: number): Promise<number> {
	return await countRows(sql`SELECT COUNT(*) AS count FROM time_flows WHERE user_id = ${userId}`);
}

/** Entries for this account, oldest first. */
async function entriesOf(userId: number) {
	return await query<{ id: number; start_time: string; end_time: string; time_bucket_id: number; description: string | null }>(
		sql`SELECT id, start_time, end_time, time_bucket_id, description FROM time_entries WHERE user_id = ${userId} ORDER BY id`,
	);
}

describe("FlowService", () => {
	const flowService = resolve("flowService");

	let user: TestUser;
	let bucketId: number;
	let otherBucketId: number;

	beforeEach(async () => {
		// A new account per test: the flow is a singleton per user, so tests
		// that share one would be sharing the very thing they are asserting on.
		user = await createUser();
		bucketId = await createBucket(user.id, { name: "Deep work", code: "DW" });
		otherBucketId = await createBucket(user.id, { name: "Email", code: "EM" });
	});

	describe("newFlow", () => {
		it("starts a flow with its tags and reads it back with the bucket joined on", async () => {
			const tagId = await createTag(user.id, { code: "T1" });

			expect(await flowService.newFlow(user.id, { timeBucketId: bucketId, description: "writing", newTags: [tagId] })).toBe(
				true,
			);

			const current = await flowService.getCurrentFlow(user.id);

			expect(current.IsRunning).toBe(true);
			expect(current.TimeBucketCode).toBe("DW");
			expect(current.Description).toBe("writing");
			expect(current.Tags).toEqual([tagId]);
		});

		it("closes the running flow into an entry, moving its tags across, and repoints the flow", async () => {
			const tagId = await createTag(user.id);
			const startTime = Math.floor(Date.now() / 1000) - HOUR;

			await flowService.newFlow(user.id, { timeBucketId: bucketId, description: "first", startTime, newTags: [tagId] });
			await flowService.newFlow(user.id, { timeBucketId: otherBucketId, description: "second", newTags: [] });

			const entries = await entriesOf(user.id);

			expect(entries).toHaveLength(1);
			expect(Number(entries[0]!.start_time)).toBe(startTime);
			expect(entries[0]!.time_bucket_id).toBe(bucketId);
			expect(entries[0]!.description).toBe("first");

			// The tag followed the time into the entry rather than staying on the
			// flow, which now belongs to a different bucket.
			const entryTags = await countRows(
				sql`SELECT COUNT(*) AS count FROM entry_tags WHERE entry_id = ${entries[0]!.id} AND tag_id = ${tagId}`,
			);
			expect(entryTags).toBe(1);
			expect(await countRows(sql`SELECT COUNT(*) AS count FROM flow_tags WHERE tag_id = ${tagId}`)).toBe(0);

			// Still one flow: the old one was repointed, not replaced.
			expect(await flowCount(user.id)).toBe(1);
			expect((await flowService.getCurrentFlow(user.id)).TimeBucketCode).toBe("EM");
		});

		it("writes nothing when the bucket belongs to somebody else", async () => {
			const stranger = await createUser();
			const theirBucket = await createBucket(stranger.id);

			expect(await flowService.newFlow(user.id, { timeBucketId: theirBucket, newTags: [] })).toBe(false);
			expect(await flowCount(user.id)).toBe(0);
		});

		it("writes nothing when one of the tags belongs to somebody else", async () => {
			const stranger = await createUser();
			const theirTag = await createTag(stranger.id);
			const ourTag = await createTag(user.id);

			expect(await flowService.newFlow(user.id, { timeBucketId: bucketId, newTags: [ourTag, theirTag] })).toBe(false);

			expect(await flowCount(user.id)).toBe(0);
			expect(await countRows(sql`SELECT COUNT(*) AS count FROM flow_tags WHERE tag_id = ${ourTag}`)).toBe(0);
		});
	});

	describe("stopFlow", () => {
		it("turns the flow into an entry and clears the flow and its tags", async () => {
			const tagId = await createTag(user.id);
			const startTime = Math.floor(Date.now() / 1000) - HOUR;
			await flowService.newFlow(user.id, { timeBucketId: bucketId, description: "session", startTime, newTags: [tagId] });

			expect(await flowService.stopFlow(user.id)).toBe(true);

			const entries = await entriesOf(user.id);

			expect(entries).toHaveLength(1);
			expect(Number(entries[0]!.start_time)).toBe(startTime);
			expect(Number(entries[0]!.end_time)).toBeGreaterThanOrEqual(startTime);
			expect(await flowCount(user.id)).toBe(0);
			expect(await countRows(sql`SELECT COUNT(*) AS count FROM flow_tags WHERE tag_id = ${tagId}`)).toBe(0);
			expect(
				await countRows(sql`SELECT COUNT(*) AS count FROM entry_tags WHERE entry_id = ${entries[0]!.id}`),
			).toBe(1);
		});

		it("does nothing when no flow is running", async () => {
			expect(await flowService.stopFlow(user.id)).toBe(false);
			expect(await entriesOf(user.id)).toHaveLength(0);
		});
	});

	describe("splitFlow", () => {
		it("banks the time up to the split point and restarts the flow there", async () => {
			const startTime = Math.floor(Date.now() / 1000) - 2 * HOUR;
			const splitTimestamp = startTime + HOUR;
			await flowService.newFlow(user.id, { timeBucketId: bucketId, description: "long haul", startTime, newTags: [] });

			expect(await flowService.splitFlow(user.id, { splitTimestamp, timeBucketId: otherBucketId })).toBe(true);

			const entries = await entriesOf(user.id);

			expect(entries).toHaveLength(1);
			expect(Number(entries[0]!.start_time)).toBe(startTime);
			expect(Number(entries[0]!.end_time)).toBe(splitTimestamp);
			expect(entries[0]!.time_bucket_id).toBe(bucketId);

			const current = await flowService.getCurrentFlow(user.id);

			expect(current.StartTime).toBe(splitTimestamp);
			expect(current.TimeBucketCode).toBe("EM");
		});
	});

	describe("concurrent flow transitions", () => {
		/**
		 * Every transition reads the current flow, decides, and only then opens
		 * its transaction. Nothing holds a lock across that gap and nothing in
		 * the schema says a user has at most one flow, so two requests arriving
		 * together both act on what they read.
		 *
		 * The two tests below pin down what the database actually does with
		 * that today. They are deliberately written as descriptions of the
		 * current behaviour rather than of the desired behaviour: serializing
		 * these transitions means either a unique index on `time_flows.user_id`
		 * or a lock taken inside the transaction, which is a change to the app
		 * rather than to its tests. When that change lands, these two
		 * expectations are what should fail and be rewritten — which is the
		 * point of having them.
		 *
		 * The two racing tests warm the connection pool first; see
		 * `warmConnectionPool`. Without that the second call spends its first
		 * moments opening a connection, the two never overlap, and the tests
		 * pass by not reproducing anything.
		 */

		it("has nothing in the schema stopping an account from holding two flows at once", async () => {
			// The root cause, with no timing in it: "one flow per user" is a
			// convention the services keep, not a constraint the database
			// enforces, which is why two of them racing can break it.
			await createFlow(user.id, { bucketId, startTime: 1_700_000_000 });
			await createFlow(user.id, { bucketId: otherBucketId, startTime: 1_700_000_100 });

			expect(await flowCount(user.id)).toBe(2);
		});

		it("lets two simultaneous stops bank the same stretch of time twice", async () => {
			const startTime = Math.floor(Date.now() / 1000) - HOUR;
			await flowService.newFlow(user.id, { timeBucketId: bucketId, description: "double stop", startTime, newTags: [] });

			await warmConnectionPool();

			const results = await Promise.all([flowService.stopFlow(user.id), flowService.stopFlow(user.id)]);

			// Both callers were told they stopped a flow, and the flow is gone.
			expect(results).toEqual([true, true]);
			expect(await flowCount(user.id)).toBe(0);

			// Known gap: each call read the flow before either transaction
			// opened, so both wrote the entry. The hour is now on the books
			// twice.
			const entries = await entriesOf(user.id);
			expect(entries).toHaveLength(2);
			expect(entries.every((entry) => Number(entry.start_time) === startTime)).toBe(true);
		});

		it("lets two simultaneous starts leave the account with two flows", async () => {
			await warmConnectionPool();

			const results = await Promise.all([
				flowService.newFlow(user.id, { timeBucketId: bucketId, description: "a", newTags: [] }),
				flowService.newFlow(user.id, { timeBucketId: otherBucketId, description: "b", newTags: [] }),
			]);

			expect(results).toEqual([true, true]);

			// Known gap: both calls saw no running flow and inserted one. From
			// here `getCurrentFlow` reports whichever row PostgreSQL returns
			// first and every later transition acts on that one, so the other
			// flow is unreachable — it can never be stopped, and its time is
			// never banked.
			expect(await flowCount(user.id)).toBe(2);

			const current = await flowService.getCurrentFlow(user.id);
			expect(current.IsRunning).toBe(true);
		});
	});
});
