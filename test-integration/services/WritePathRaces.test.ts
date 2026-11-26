import { afterEach, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import { resolve } from "../helpers/container";
import { query, waitForBlockedStatement } from "../helpers/database";
import { createBucket, createEntry, createFlow, createTag, createUser } from "../helpers/factories";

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
	}
	return [await running, await queued!];
}

afterEach(() => vi.restoreAllMocks());

describe("write path races", () => {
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
		)).toEqual([true, true]);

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

		// Both calls reach the existence check before either writes, unless
		// the first holds a lock that keeps the second from getting there; a
		// short timeout lets the first go on alone in that case.
		const repo = resolve("tagRepository");
		const original = repo.getFlowTagsByFlowId.bind(repo);
		const bothArrived = deferred();
		let arrived = 0;
		vi.spyOn(repo, "getFlowTagsByFlowId").mockImplementation(async (flowId) => {
			if (++arrived === 2) bothArrived.release();
			await Promise.race([bothArrived.promise, new Promise((done) => setTimeout(done, 300))]);
			return await original(flowId);
		});

		expect(await Promise.all([
			resolve("flowService").addTagToCurrentFlow(user.id, { tagId: tag }),
			resolve("flowService").addTagToCurrentFlow(user.id, { tagId: tag }),
		])).toEqual([true, true]);
		vi.restoreAllMocks();

		expect(await query(sql`SELECT * FROM flow_tags WHERE tag_id = ${tag}`)).toHaveLength(1);
		expect(await resolve("flowService").stopFlow(user.id)).toBe(true);
		expect(await query(sql`SELECT * FROM entry_tags WHERE tag_id = ${tag}`)).toHaveLength(1);
	});

	it("D10: a stop waits for a tag being added and banks it", async () => {
		const user = await createUser();
		const bucket = await createBucket(user.id);
		const tag = await createTag(user.id);
		await createFlow(user.id, { bucketId: bucket, startTime: Math.floor(Date.now() / 1000) - 3600 });

		// Pause the tag addition after it has found the running flow.
		const repo = resolve("tagRepository");
		const original = repo.getFlowTagsByFlowId.bind(repo);
		const found = deferred();
		const proceed = deferred();
		vi.spyOn(repo, "getFlowTagsByFlowId").mockImplementationOnce(async (flowId) => {
			found.release();
			await proceed.promise;
			return await original(flowId);
		});

		const adding = resolve("flowService").addTagToCurrentFlow(user.id, { tagId: tag });
		let stopping: Promise<boolean> | undefined;
		try {
			await found.promise;
			stopping = resolve("flowService").stopFlow(user.id);
			await waitForBlockedStatement("time_flows");
		} finally {
			proceed.release();
		}

		expect(await Promise.all([adding, stopping!])).toEqual([true, true]);
		expect(await query(sql`SELECT * FROM entry_tags WHERE tag_id = ${tag}`)).toHaveLength(1);
		expect(await query(sql`SELECT * FROM time_flows WHERE user_id = ${user.id}`)).toHaveLength(0);
	});
});
