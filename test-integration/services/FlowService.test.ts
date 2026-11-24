import { describe, it, expect, beforeEach } from "vitest";
import { sql } from "drizzle-orm";
import { countRows, expectDatabaseError, openSeparateConnection, query, waitForBlockedStatement, warmConnectionPool } from "../helpers/database";
import { resolve } from "../helpers/container";
import { createBucket, createFlow, createTag, createUser, type TestUser } from "../helpers/factories";

/**
 * The running timer, against a real database.
 *
 * Starting, replacing, splitting and stopping a flow each write to two or three
 * tables at once, so this is where "did the transaction actually commit
 * together?" is a question with an answer. It is also where the concurrency
 * class from the audit lives: these transitions decide what to do by reading
 * the flow, which is only safe because the read now happens inside the
 * transaction and takes a lock — and, where there is no row to lock, because
 * `time_flows.user_id` is unique.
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

		it("leaves a timer the caller expected not to be running alone", async () => {
			const startTime = Math.floor(Date.now() / 1000) - HOUR;
			await flowService.newFlow(user.id, { timeBucketId: bucketId, description: "elsewhere", startTime, newTags: [] });

			expect(await flowService.newFlow(user.id, { timeBucketId: otherBucketId, expectedStartTime: null })).toBe(false);
			expect(await entriesOf(user.id)).toHaveLength(0);
			const current = await flowService.getCurrentFlow(user.id);
			expect(current.TimeBucketCode).toBe("DW");
			expect(current.StartTime).toBe(startTime);

			// Expecting that very timer, the start banks and replaces it.
			expect(await flowService.newFlow(user.id, { timeBucketId: otherBucketId, expectedStartTime: startTime })).toBe(true);
			expect(await entriesOf(user.id)).toHaveLength(1);
			expect((await flowService.getCurrentFlow(user.id)).TimeBucketCode).toBe("EM");
		});
	});

	describe("replaceFlow", () => {
		/** `flow_tags` rows for the account's flow: their own id and the tag they point at. */
		async function flowTagRows(userId: number) {
			return await query<{ id: number; tag_id: number }>(
				sql`SELECT ft.id, ft.tag_id FROM flow_tags ft
					JOIN time_flows tf ON tf.id = ft.flow_id
					WHERE tf.user_id = ${userId} ORDER BY ft.tag_id`,
			);
		}

		it("clears the last tag when an empty list is given", async () => {
			const tagId = await createTag(user.id, { code: "T1" });
			await flowService.newFlow(user.id, { timeBucketId: bucketId, newTags: [tagId] });

			expect(await flowService.replaceFlow(user.id, { timeBucketId: bucketId, newTags: [] })).toBe(true);

			expect((await flowService.getCurrentFlow(user.id)).Tags).toEqual([]);
			expect(await countRows(sql`SELECT COUNT(*) AS count FROM flow_tags WHERE tag_id = ${tagId}`)).toBe(0);
		});

		it("swaps one tag for another of the same count", async () => {
			const first = await createTag(user.id, { code: "T1" });
			const second = await createTag(user.id, { code: "T2" });
			await flowService.newFlow(user.id, { timeBucketId: bucketId, newTags: [first] });

			expect(await flowService.replaceFlow(user.id, { timeBucketId: bucketId, newTags: [second] })).toBe(true);

			expect((await flowService.getCurrentFlow(user.id)).Tags).toEqual([second]);
		});

		it("leaves the very rows untouched when the same set is resubmitted in another order", async () => {
			const first = await createTag(user.id, { code: "T1" });
			const second = await createTag(user.id, { code: "T2" });
			await flowService.newFlow(user.id, { timeBucketId: bucketId, newTags: [first, second] });

			const before = await flowTagRows(user.id);

			expect(await flowService.replaceFlow(user.id, { timeBucketId: bucketId, newTags: [second, first] })).toBe(true);

			// The same row ids survive, so the tags were never deleted and rewritten.
			expect(await flowTagRows(user.id)).toEqual(before);
		});

		it("stores one row for a repeated tag id", async () => {
			const tagId = await createTag(user.id, { code: "T1" });
			await flowService.newFlow(user.id, { timeBucketId: bucketId, newTags: [] });

			expect(await flowService.replaceFlow(user.id, { timeBucketId: bucketId, newTags: [tagId, tagId] })).toBe(true);

			expect((await flowService.getCurrentFlow(user.id)).Tags).toEqual([tagId]);
			expect(await countRows(sql`SELECT COUNT(*) AS count FROM flow_tags WHERE tag_id = ${tagId}`)).toBe(1);
		});

		it("writes nothing when a submitted tag belongs to somebody else", async () => {
			const ourTag = await createTag(user.id, { code: "T1" });
			const stranger = await createUser();
			const theirTag = await createTag(stranger.id);
			await flowService.newFlow(user.id, { timeBucketId: bucketId, newTags: [ourTag] });

			expect(await flowService.replaceFlow(user.id, { timeBucketId: bucketId, newTags: [ourTag, theirTag] })).toBe(false);

			// The rejected replace changed nothing: the original tag is still there.
			expect((await flowService.getCurrentFlow(user.id)).Tags).toEqual([ourTag]);
		});

		// A timer running longer than an entry may last keeps its stored start
		// through an edit of its other fields, because the form resends it.
		// Whether it is the stored start is decided under the flow's row lock:
		// a split or switch that replaces the segment in between must not let
		// the edit land on the new segment.
		it("refuses an old unchanged start once a concurrent switch has replaced the segment", async () => {
			const longAgo = Math.floor(Date.now() / 1000) - 40 * 24 * HOUR;
			await createFlow(user.id, { bucketId, startTime: longAgo, description: "forgotten" });
			const blocker = await openSeparateConnection();

			let editing: Promise<boolean>;
			try {
				// The switch: holds the flow row and restarts it as a new segment.
				await blocker.query("BEGIN");
				await blocker.query(
					`UPDATE time_flows SET start_time = $1, description = $2, time_bucket_id = $3 WHERE user_id = $4`,
					[Math.floor(Date.now() / 1000), "new segment", otherBucketId, user.id],
				);

				editing = flowService.replaceFlow(user.id, { timeBucketId: bucketId, description: "renamed", startTime: longAgo });

				await waitForBlockedStatement("time_flows");
				await blocker.query("COMMIT");
			}
			finally {
				await blocker.end();
			}

			expect(await editing).toBe(false);
			expect((await flowService.getCurrentFlow(user.id)).Description).toBe("new segment");
		});

		it("still edits a long-running timer whose start is sent back unchanged", async () => {
			const longAgo = Math.floor(Date.now() / 1000) - 40 * 24 * HOUR;
			await createFlow(user.id, { bucketId, startTime: longAgo, description: "forgotten" });

			expect(await flowService.replaceFlow(user.id, { timeBucketId: bucketId, description: "renamed", startTime: longAgo })).toBe(true);

			const current = await flowService.getCurrentFlow(user.id);
			expect(current.Description).toBe("renamed");
			expect(current.StartTime).toBe(longAgo);
		});

		it("leaves the tags alone when the field is omitted", async () => {
			const tagId = await createTag(user.id, { code: "T1" });
			await flowService.newFlow(user.id, { timeBucketId: bucketId, newTags: [tagId] });

			expect(await flowService.replaceFlow(user.id, { timeBucketId: otherBucketId })).toBe(true);

			const current = await flowService.getCurrentFlow(user.id);
			expect(current.TimeBucketCode).toBe("EM");
			expect(current.Tags).toEqual([tagId]);
		});
	});

	describe("stopFlow", () => {
		it("leaves a timer other than the one the caller expected running", async () => {
			const startTime = Math.floor(Date.now() / 1000) - HOUR;
			await flowService.newFlow(user.id, { timeBucketId: bucketId, startTime, newTags: [] });

			expect(await flowService.stopFlow(user.id, { expectedStartTime: startTime - 60 })).toBe(false);
			expect(await flowCount(user.id)).toBe(1);
			expect(await entriesOf(user.id)).toHaveLength(0);

			expect(await flowService.stopFlow(user.id, { expectedStartTime: startTime })).toBe(true);
			expect(await flowCount(user.id)).toBe(0);
		});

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
		it("banks original tags and atomically replaces only the continuing tags", async () => {
			const oldTag = await createTag(user.id, { code: "OLD" });
			const newTag = await createTag(user.id, { code: "NEW" });
			const startTime = Math.floor(Date.now() / 1000) - 2 * HOUR;
			await flowService.newFlow(user.id, {
				timeBucketId: bucketId,
				startTime,
				newTags: [oldTag],
			});
			expect(
				await flowService.splitFlow(user.id, {
					splitTimestamp: startTime + HOUR,
					timeBucketId: otherBucketId,
					newTags: [newTag, newTag],
				}),
			).toBe(true);
			const entries = await entriesOf(user.id);
			expect(
				await countRows(
					sql`SELECT COUNT(*) AS count FROM entry_tags WHERE entry_id = ${entries[0]!.id} AND tag_id = ${oldTag}`,
				),
			).toBe(1);
			expect((await flowService.getCurrentFlow(user.id)).Tags).toEqual([
				newTag,
			]);
			const stranger = await createUser();
			const foreignTag = await createTag(stranger.id);
			expect(
				await flowService.splitFlow(user.id, {
					splitTimestamp: startTime + HOUR + 60,
					newTags: [foreignTag],
				}),
			).toBe(false);
			expect(await entriesOf(user.id)).toHaveLength(1);
			expect((await flowService.getCurrentFlow(user.id)).Tags).toEqual([
				newTag,
			]);
			expect(
				await flowService.splitFlow(user.id, {
					splitTimestamp: startTime + HOUR + 60,
					newTags: [],
				}),
			).toBe(true);
			expect((await flowService.getCurrentFlow(user.id)).Tags).toEqual([]);
		});

		it("refuses a switch decided from a timer that has since been switched", async () => {
			// Two devices each saw the timer that started at startTime. The first
			// switch moves its start to the split point, so the second finds a
			// timer it never saw and changes nothing.
			const startTime = Math.floor(Date.now() / 1000) - 2 * HOUR;
			await flowService.newFlow(user.id, { timeBucketId: bucketId, startTime, newTags: [] });

			expect(await flowService.splitFlow(user.id, { splitTimestamp: startTime + HOUR, timeBucketId: otherBucketId, expectedStartTime: startTime })).toBe(true);
			expect(await flowService.splitFlow(user.id, { splitTimestamp: startTime + HOUR + 60, timeBucketId: bucketId, expectedStartTime: startTime })).toBe(false);

			expect(await entriesOf(user.id)).toHaveLength(1);
			const current = await flowService.getCurrentFlow(user.id);
			expect(current.TimeBucketCode).toBe("EM");
			expect(current.StartTime).toBe(startTime + HOUR);
		});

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
		 * Every transition used to read the current flow, decide, and only then
		 * open its transaction, with nothing holding a lock across that gap and
		 * nothing in the schema saying an account has at most one flow. Two
		 * requests arriving together therefore both acted on what they read:
		 * two stops banked the same stretch of time twice, and two starts left
		 * the account with a second, unreachable flow.
		 *
		 * Both halves are now closed. The reads happen inside the transaction
		 * through `SELECT ... FOR UPDATE`, which serializes transitions on an
		 * existing flow; and `time_flows.user_id` is unique, which is what
		 * covers the case where there is no row to lock yet. These tests assert
		 * the invariants — one entry per stretch of time, one flow per account
		 * — rather than the timing, so they hold whichever caller wins.
		 *
		 * The racing tests warm the connection pool first; see
		 * `warmConnectionPool`. Without that the second call spends its first
		 * moments opening a connection, the two never overlap, and the tests
		 * pass by not reproducing anything.
		 */

		it("refuses a second flow row for the account outright", async () => {
			// The root cause, with no timing in it: "one flow per account" is
			// now the database's rule, not a convention the services keep.
			await createFlow(user.id, { bucketId, startTime: 1_700_000_000 });

			const error = await expectDatabaseError(async () =>
				await createFlow(user.id, { bucketId: otherBucketId, startTime: 1_700_000_100 }),
			);

			expect(error.code).toBe("23505");
			expect(await flowCount(user.id)).toBe(1);
		});

		it("banks the stretch once when two stops arrive together", async () => {
			const startTime = Math.floor(Date.now() / 1000) - HOUR;
			await flowService.newFlow(user.id, { timeBucketId: bucketId, description: "double stop", startTime, newTags: [] });

			await warmConnectionPool();

			const results = await Promise.all([flowService.stopFlow(user.id), flowService.stopFlow(user.id)]);

			// One caller stopped the flow; the other found none left to stop
			// and is told so rather than being told it succeeded.
			expect([...results].sort()).toEqual([false, true]);
			expect(await flowCount(user.id)).toBe(0);

			const entries = await entriesOf(user.id);

			expect(entries).toHaveLength(1);
			expect(Number(entries[0]!.start_time)).toBe(startTime);
		});

		it("banks the stretch once when two splits arrive together", async () => {
			const startTime = Math.floor(Date.now() / 1000) - 2 * HOUR;
			const splitTimestamp = startTime + HOUR;
			await flowService.newFlow(user.id, { timeBucketId: bucketId, description: "double split", startTime, newTags: [] });

			await warmConnectionPool();

			await Promise.all([
				flowService.splitFlow(user.id, { splitTimestamp }),
				flowService.splitFlow(user.id, { splitTimestamp }),
			]);

			// The loser splits whatever the winner left running, so it may bank
			// a second, zero-length stretch from the split point — but never a
			// second copy of the hour before it.
			const entries = await entriesOf(user.id);
			const bankedFromStart = entries.filter((entry) => Number(entry.start_time) === startTime);

			expect(bankedFromStart).toHaveLength(1);
			expect(Number(bankedFromStart[0]!.end_time)).toBe(splitTimestamp);
			expect(await flowCount(user.id)).toBe(1);
		});

		it("leaves exactly one flow when two starts arrive together", async () => {
			await warmConnectionPool();

			const results = await Promise.all([
				flowService.newFlow(user.id, { timeBucketId: bucketId, description: "a", newTags: [] }),
				flowService.newFlow(user.id, { timeBucketId: otherBucketId, description: "b", newTags: [] }),
			]);

			// Two outcomes are both correct, and which one happens is a matter
			// of microseconds: the second call is either refused by the unique
			// constraint (nothing existed to lock, so it reports starting
			// nothing) or it takes the lock after the first committed and
			// legitimately banks that flow before repointing it. Asserting one
			// of them would be asserting the timing. What holds either way is
			// that the account keeps one flow and every start after the first
			// banked the one it displaced — no stranded rows, no false success.
			const started = results.filter(Boolean).length;

			expect(started).toBeGreaterThanOrEqual(1);
			expect(await flowCount(user.id)).toBe(1);

			const current = await flowService.getCurrentFlow(user.id);

			expect(current.IsRunning).toBe(true);
			// The flow that survived is a real one, reachable and stoppable.
			expect(await flowService.stopFlow(user.id)).toBe(true);
			expect(await flowCount(user.id)).toBe(0);

			// How many entries this banked is a matter of microseconds too: a
			// flow started and stopped inside the same second has no elapsed
			// time, and a transition never mints a zero-length entry — the
			// `time_entries` check constraint would refuse it anyway. What has
			// to hold is that everything banked along the way runs forwards.
			const banked = await entriesOf(user.id);

			expect(banked.length).toBeLessThanOrEqual(started);
			for (const entry of banked) {
				expect(Number(entry.end_time)).toBeGreaterThan(Number(entry.start_time));
			}
		});

		it("tells the losing start that it started nothing, and writes none of it", async () => {
			// The refusal path deliberately rather than by luck. Another
			// connection holds an uncommitted flow: `newFlow` reads under its
			// lock and sees nothing, because the row is not committed, and its
			// own insert then blocks on the unique constraint until that
			// commits. That is the interleaving the race produces — and the one
			// that used to leave the account with a second, unreachable flow.
			const tagId = await createTag(user.id, { code: "LOSE" });
			const blocker = await openSeparateConnection();

			let losing: Promise<boolean>;

			try {
				await blocker.query("BEGIN");
				await blocker.query(
					`INSERT INTO time_flows (user_id, time_bucket_id, description, start_time) VALUES ($1, $2, $3, $4)`,
					[user.id, bucketId, "held open", 1_700_000_000],
				);

				losing = flowService.newFlow(user.id, { timeBucketId: otherBucketId, description: "refused", newTags: [tagId] });

				// Commit only once the server says the other insert is waiting
				// on the constraint, so the outcome does not depend on timing.
				await waitForBlockedStatement("time_flows");
				await blocker.query("COMMIT");
			}
			finally {
				await blocker.end();
			}

			expect(await losing).toBe(false);

			// The flow that committed is the only one, and the refused call
			// left nothing at all behind: no second flow, no banked entry, no
			// tag row from the half it had already written.
			expect(await flowCount(user.id)).toBe(1);
			expect((await flowService.getCurrentFlow(user.id)).Description).toBe("held open");
			expect(await entriesOf(user.id)).toHaveLength(0);
			expect(await countRows(sql`SELECT COUNT(*) AS count FROM flow_tags WHERE tag_id = ${tagId}`)).toBe(0);
		});

		it("rolls the losing start back whole, leaving no orphaned tags", async () => {
			const tagId = await createTag(user.id, { code: "RACE" });

			await warmConnectionPool();

			const results = await Promise.all([
				flowService.newFlow(user.id, { timeBucketId: bucketId, newTags: [] }),
				flowService.newFlow(user.id, { timeBucketId: otherBucketId, newTags: [tagId] }),
			]);

			expect(results.some(Boolean)).toBe(true);

			// The survivor carries exactly the tags of the call that left it —
			// whether that call won the insert or arrived second and repointed
			// the flow. Nothing half-applied either way.
			const current = await flowService.getCurrentFlow(user.id);

			expect(current.Tags).toEqual(current.TimeBucketId === otherBucketId ? [tagId] : []);

			// And no tag row was left pointing at a flow that got rolled back.
			const orphanedTags = await countRows(
				sql`SELECT COUNT(*) AS count FROM flow_tags WHERE flow_id NOT IN (SELECT id FROM time_flows)`,
			);

			expect(orphanedTags).toBe(0);
		});
	});
});
