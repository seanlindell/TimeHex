import { afterEach, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import { resolve } from "../helpers/container";
import { openSeparateConnection, query, waitForBlockedStatement } from "../helpers/database";
import { createBucket, createEntry, createFlow, createGoal, createTag, createUser } from "../helpers/factories";

function deferred() {
	let release!: () => void;
	const promise = new Promise<void>((done) => { release = done; });
	return { promise, release };
}

/**
 * Holds the first write's account cache lock until `release`, so a second
 * write of the same account has to queue behind it rather than interleave.
 */
function holdCacheLockOnce() {
	const repo = resolve("dayRecordRepository");
	const original = repo.lockUserCache.bind(repo);
	const locked = deferred();
	const proceed = deferred();
	vi.spyOn(repo, "lockUserCache").mockImplementationOnce(async (userId) => {
		await original(userId);
		locked.release();
		await proceed.promise;
	});
	return { locked: locked.promise, release: proceed.release };
}

/**
 * Pauses the first call of a repository method until `release`, after the
 * write that made it has taken whatever locks it took before that call.
 */
function pauseTagWrite(method: "getFlowTagsByFlowId" | "deleteFlowTagsByFlowId" | "deleteTagById") {
	const repo = resolve("tagRepository");
	const reached = deferred();
	const proceed = deferred();
	function paused<T>(original: (id: number) => Promise<T>) {
		return async (id: number) => {
			reached.release();
			await proceed.promise;
			return await original(id);
		};
	}
	// Keep the read's array return type separate from the deletes' booleans.
	const implementation = method === "getFlowTagsByFlowId"
		? paused(repo.getFlowTagsByFlowId.bind(repo))
		: paused(repo[method].bind(repo));
	vi.spyOn(repo, method).mockImplementationOnce(implementation);
	return { reached: reached.promise, release: proceed.release };
}

/** Runs `second` while `first` holds the account's cache lock, then lets both finish. */
async function queueBehind<T>(first: () => Promise<T>, second: () => Promise<T>): Promise<[T, T]> {
	const hold = holdCacheLockOnce();
	const running = first();
	let queued: Promise<T> | undefined;
	try {
		await hold.locked;
		queued = second();
		await waitForBlockedStatement("pg_advisory_xact_lock");
	} finally {
		hold.release();
		// Both finish before the next test, even when the wait above failed.
		await Promise.allSettled([running, queued]);
	}
	return [await running, await queued!];
}

afterEach(() => vi.restoreAllMocks());

describe("write path races", () => {
	it("USE2-11: two identical Quick Entry writes share one entry and its tag", async () => {
		const user = await createUser();
		const bucket = await createBucket(user.id);
		const tag = await createTag(user.id);
		const input = {
			timeBucketId: bucket,
			startTime: 1_700_000_000,
			endTime: 1_700_001_800,
			description: "Standup sync",
			newTags: [tag],
			quickEntry: true,
		};

		const create = () => resolve("entryService").createEntry(user.id, input);
		const [firstId, secondId] = await queueBehind(create, create);
		expect(firstId).toEqual(expect.any(Number));
		expect(secondId).toBe(firstId);
		expect(await query(sql`SELECT id FROM time_entries WHERE user_id = ${user.id}`)).toEqual([{ id: firstId }]);
		expect(await query(sql`SELECT entry_id, tag_id FROM entry_tags WHERE tag_id = ${tag}`))
			.toEqual([{ entry_id: firstId, tag_id: tag }]);
	});

	it("D1: two splits of one entry split it once, keeping its duration and tags", async () => {
		const user = await createUser();
		const bucket = await createBucket(user.id);
		const tag = await createTag(user.id);
		const end = 1_900_000_000;
		const entry = await createEntry(user.id, { bucketId: bucket, startTime: end - 3600, endTime: end });
		await resolve("tagRepository").createEntryTags(entry, [tag]);
		const input = { id: entry, splitTimestamp: end - 1800 };

		const results = await queueBehind(
			() => resolve("entryService").splitEntry(user.id, input),
			() => resolve("entryService").splitEntry(user.id, input),
		);

		expect(results).toEqual([true, false]);
		const rows = await query<{ count: string; duration: string }>(sql`SELECT COUNT(*) AS count, SUM(end_time - start_time) AS duration FROM time_entries WHERE user_id = ${user.id}`);
		expect(Number(rows[0]!.count)).toBe(2);
		expect(Number(rows[0]!.duration)).toBe(3600);
		const tags = await query(sql`SELECT et.* FROM entry_tags et JOIN time_entries e ON e.id = et.entry_id WHERE e.user_id = ${user.id}`);
		expect(tags).toHaveLength(2);
	});

	it("D14: two partial edits of one entry both land", async () => {
		const user = await createUser();
		const bucket = await createBucket(user.id);
		const other = await createBucket(user.id);
		const entry = await createEntry(user.id, { bucketId: bucket, startTime: 1_900_000_000, endTime: 1_900_003_600 });

		expect(await queueBehind(
			() => resolve("entryService").editEntry(user.id, { id: entry, description: "new description", newTags: [] }),
			() => resolve("entryService").editEntry(user.id, { id: entry, timeBucketId: other, newTags: [] }),
		)).toEqual([{ success: true }, { success: true }]);

		const stored = await resolve("entryService").getEntryById(entry, user.id);
		expect(stored!.Description).toBe("new description");
		expect(stored!.TimeBucketId).toBe(other);
	});

	it("D4: a permanent bucket delete that queues behind a switch away keeps the new timer", async () => {
		const user = await createUser();
		const deleted = await createBucket(user.id, { deleted: true });
		const live = await createBucket(user.id);
		await createFlow(user.id, { bucketId: deleted, startTime: Math.floor(Date.now() / 1000) - 3600 });

		expect(await queueBehind(
			() => resolve("flowService").newFlow(user.id, { timeBucketId: live }),
			() => resolve("bucketService").permanentlyDeleteBucket(deleted, user.id),
		)).toEqual([true, true]);

		expect((await resolve("flowService").getCurrentFlow(user.id)).TimeBucketId).toBe(live);
	});

	// #318: the goal form was open while another device archived the bucket.
	for (const edit of [false, true]) {
		it(`${edit ? "a goal edit adding" : "a goal created on"} a bucket queues behind its archive and is refused`, async () => {
			const user = await createUser();
			const kept = await createBucket(user.id);
			const archived = await createBucket(user.id);
			const goalId = edit ? await createGoal(user.id, { bucketIds: [kept] }) : null;
			const input = {
				name: "Focus", code: "FOC", color: "#4f46e5", weight: 1, favorite: false,
				buckets: [kept, archived],
				goalRanges: [{ Minimum: 3600, Maximum: null, TimeType: "all_days" }],
			};
			const goalService = resolve("goalService");

			const [deleted, saved] = await queueBehind<unknown>(
				() => resolve("bucketService").deleteBucket(archived, user.id),
				() => goalId == null ? goalService.createGoal(user.id, input) : goalService.updateGoal(user.id, goalId, input),
			);

			expect(deleted).toBe(true);
			expect(saved).toEqual({ success: false, error: expect.stringContaining("was deleted") });
			expect(await query(sql`SELECT * FROM time_goal_buckets WHERE time_bucket_id = ${archived}`)).toHaveLength(0);
			expect((await goalService.getActiveGoals(user.id)).map((goal) => goal.Id)).toEqual(goalId == null ? [] : [goalId]);
		});
	}

	it("a stop and a switch bank the running stretch once", async () => {
		const user = await createUser();
		const bucket = await createBucket(user.id);
		const other = await createBucket(user.id);
		const start = Math.floor(Date.now() / 1000) - 3600;
		await createFlow(user.id, { bucketId: bucket, startTime: start });

		await queueBehind(
			() => resolve("flowService").stopFlow(user.id),
			() => resolve("flowService").newFlow(user.id, { timeBucketId: other }),
		);

		const rows = await query(sql`SELECT * FROM time_entries WHERE user_id = ${user.id} AND start_time = ${start}`);
		expect(rows).toHaveLength(1);
		const flows = await query<{ time_bucket_id: number }>(sql`SELECT * FROM time_flows WHERE user_id = ${user.id}`);
		expect(flows).toHaveLength(1);
		expect(flows[0]!.time_bucket_id).toBe(other);
	});

	it("D10: adding the same tag twice at once stores it once", async () => {
		const user = await createUser();
		const bucket = await createBucket(user.id);
		const tag = await createTag(user.id);
		await createFlow(user.id, { bucketId: bucket, startTime: Math.floor(Date.now() / 1000) - 3600 });

		// Pause the first addition after it has found the running flow, and
		// check that the second waits for it rather than reading alongside.
		const resume = pauseTagWrite("getFlowTagsByFlowId");
		const first = resolve("flowService").addTagToCurrentFlow(user.id, { tagId: tag });
		let second: Promise<boolean> | undefined;
		try {
			await resume.reached;
			second = resolve("flowService").addTagToCurrentFlow(user.id, { tagId: tag });
			await waitForBlockedStatement("time_flows");
		} finally {
			resume.release();
			await Promise.allSettled([first, second]);
		}

		expect(await Promise.all([first, second!])).toEqual([true, true]);
		expect(await query(sql`SELECT * FROM flow_tags WHERE tag_id = ${tag}`)).toHaveLength(1);
		expect(await resolve("flowService").stopFlow(user.id)).toBe(true);
		expect(await query(sql`SELECT * FROM entry_tags WHERE tag_id = ${tag}`)).toHaveLength(1);
	});

	for (const deleteFirst of [true, false]) {
		it(`tag deletion and timer tagging serialize (deletion ${deleteFirst ? "first" : "second"})`, async () => {
			const user = await createUser();
			const bucket = await createBucket(user.id);
			const tag = await createTag(user.id);
			await createFlow(user.id, { bucketId: bucket, startTime: Math.floor(Date.now() / 1000) - 60 });
			const add = () => resolve("flowService").addTagToCurrentFlow(user.id, { tagId: tag });
			const remove = () => resolve("tagService").deleteTag(tag, user.id);
			const resume = pauseTagWrite(deleteFirst ? "deleteTagById" : "getFlowTagsByFlowId");
			const first = deleteFirst ? remove() : add();
			let second: Promise<boolean> | undefined;
			try {
				await resume.reached;
				second = deleteFirst ? add() : remove();
				await waitForBlockedStatement("time_flows");
			} finally {
				resume.release();
				await Promise.allSettled([first, second]);
			}
			expect(await Promise.all([first, second])).toEqual([true, !deleteFirst]);
			expect(await resolve("tagRepository").getTagById(tag, user.id)).toBeNull();
			expect(await query(sql`SELECT * FROM flow_tags WHERE tag_id = ${tag}`)).toHaveLength(0);
		});
	}

	// Clearing a timer's tags locks the timer, then deletes its tag rows. A
	// delete that took them the other way round would deadlock with it.
	for (const [name, remove] of [
		["a permanent delete of its bucket", (userId: number, bucketId: number) => resolve("bucketService").permanentlyDeleteBucket(bucketId, userId)],
		["an account delete", async (userId: number) => (await resolve("userService").deleteAccount(userId)) != null],
	] as const) {
		it(`clearing a timer's tags and ${name} take the timer first`, async () => {
			const user = await createUser();
			const bucket = await createBucket(user.id, { deleted: true });
			const tag = await createTag(user.id);
			const flow = await createFlow(user.id, { bucketId: bucket, startTime: Math.floor(Date.now() / 1000) - 3600 });
			await resolve("tagRepository").createFlowTags(flow, [tag]);

			const resume = pauseTagWrite("deleteFlowTagsByFlowId");
			const clearing = resolve("flowService").clearCurrentFlowTags(user.id);
			let removing: Promise<boolean> | undefined;
			try {
				await resume.reached;
				removing = remove(user.id, bucket);
				await waitForBlockedStatement("time_flows");
			} finally {
				resume.release();
				await Promise.allSettled([clearing, removing]);
			}

			expect(await Promise.all([clearing, removing!])).toEqual([true, true]);
			expect(await query(sql`SELECT * FROM time_flows WHERE user_id = ${user.id}`)).toHaveLength(0);
			expect(await query(sql`SELECT * FROM flow_tags WHERE flow_id = ${flow}`)).toHaveLength(0);
		});
	}

	it("a permanent bucket delete deletes a tag added to its timer while it waited", async () => {
		const user = await createUser();
		const bucket = await createBucket(user.id, { deleted: true });
		const tag = await createTag(user.id);
		await createFlow(user.id, { bucketId: bucket, startTime: Math.floor(Date.now() / 1000) - 3600 });

		const resume = pauseTagWrite("getFlowTagsByFlowId");
		const adding = resolve("flowService").addTagToCurrentFlow(user.id, { tagId: tag });
		let removing: Promise<boolean> | undefined;
		try {
			await resume.reached;
			removing = resolve("bucketService").permanentlyDeleteBucket(bucket, user.id);
			await waitForBlockedStatement("time_flows");
		} finally {
			resume.release();
			await Promise.allSettled([adding, removing]);
		}

		expect(await Promise.all([adding, removing!])).toEqual([true, true]);
		expect(await query(sql`SELECT * FROM time_flows WHERE user_id = ${user.id}`)).toHaveLength(0);
		expect(await query(sql`SELECT * FROM flow_tags WHERE tag_id = ${tag}`)).toHaveLength(0);
	});

	it("a permanent bucket delete doesn't wait for a timer on another bucket", async () => {
		const user = await createUser();
		const deleted = await createBucket(user.id, { deleted: true });
		const live = await createBucket(user.id);
		const flow = await createFlow(user.id, { bucketId: live, startTime: Math.floor(Date.now() / 1000) - 3600 });

		const blocker = await openSeparateConnection();
		try {
			await blocker.query("BEGIN");
			await blocker.query("SELECT id FROM time_flows WHERE id = $1 FOR UPDATE", [flow]);
			expect(await resolve("bucketService").permanentlyDeleteBucket(deleted, user.id)).toBe(true);
		} finally {
			await blocker.query("ROLLBACK");
			await blocker.end();
		}
		expect(await query(sql`SELECT * FROM time_flows WHERE id = ${flow}`)).toHaveLength(1);
	});

	it("D10: a stop waits for a tag being added and banks it", async () => {
		const user = await createUser();
		const bucket = await createBucket(user.id);
		const tag = await createTag(user.id);
		await createFlow(user.id, { bucketId: bucket, startTime: Math.floor(Date.now() / 1000) - 3600 });

		// Pause the tag addition after it has found the running flow.
		const resume = pauseTagWrite("getFlowTagsByFlowId");
		const adding = resolve("flowService").addTagToCurrentFlow(user.id, { tagId: tag });
		let stopping: Promise<boolean> | undefined;
		try {
			await resume.reached;
			stopping = resolve("flowService").stopFlow(user.id);
			await waitForBlockedStatement("time_flows");
		} finally {
			resume.release();
			await Promise.allSettled([adding, stopping]);
		}

		expect(await Promise.all([adding, stopping!])).toEqual([true, true]);
		expect(await query(sql`SELECT * FROM entry_tags WHERE tag_id = ${tag}`)).toHaveLength(1);
		expect(await query(sql`SELECT * FROM time_flows WHERE user_id = ${user.id}`)).toHaveLength(0);
	});
});
