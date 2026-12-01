import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import { resolve } from "../helpers/container";
import { query } from "../helpers/database";
import { createBucket, createTag, createUser } from "../helpers/factories";

const flow = resolve("flowService");
const now = Date.parse("2024-03-06T12:00Z") / 1000;
const start = now - 24 * 3600;

describe("timer transition regressions", () => {
	let user: number;
	let firstBucket: number;
	let firstTag: number;

	beforeEach(async () => {
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(now * 1000);
		user = (await createUser()).id;
		firstBucket = await createBucket(user);
		firstTag = await createTag(user);
		expect(await flow.newFlow(user, {
			timeBucketId: firstBucket, startTime: start, description: "first", newTags: [firstTag],
		})).toBe(true);
	});

	afterEach(() => {
		vi.restoreAllMocks();
		vi.useRealTimers();
	});

	it("returns one coherent timer snapshot when a switch commits during the read", async () => {
		const nextBucket = await createBucket(user);
		const nextTag = await createTag(user);
		const before = await flow.getCurrentFlow(user);
		const repo = resolve("flowRepository");
		const read = repo.getCurrentFlowWithBucket.bind(repo);
		let signalRead!: () => void;
		let releaseRead!: () => void;
		const firstQueryDone = new Promise<void>((done) => { signalRead = done; });
		const switchDone = new Promise<void>((done) => { releaseRead = done; });
		vi.spyOn(repo, "getCurrentFlowWithBucket").mockImplementationOnce(async (userId) => {
			const row = await read(userId);
			signalRead();
			await switchDone;
			return row;
		});

		const pendingRead = flow.getCurrentFlow(user);
		try {
			await firstQueryDone;
			expect(await flow.newFlow(user, {
				timeBucketId: nextBucket, expectedStartTime: start, description: "second", newTags: [nextTag],
			})).toBe(true);
		} finally {
			releaseRead();
			await pendingRead;
		}

		const during = await pendingRead;
		const after = await flow.getCurrentFlow(user);
		expect(after).toMatchObject({ StartTime: now, TimeBucketId: nextBucket, Tags: [nextTag] });
		expect([before, after]).toContainEqual(during);
	});

	it("banks each tag once when closing a timer with duplicate legacy tag links", async () => {
		const before = await flow.getCurrentFlow(user);
		// Servers before #275 could race two add-tag requests into duplicate links.
		await resolve("tagRepository").createFlowTags(before.Id!, [firstTag]);
		expect(await flow.stopFlow(user, { expectedStartTime: start })).toBe(true);

		const rows = await query(sql`
			SELECT e.start_time::float8 AS start, e.end_time::float8 AS end,
				ARRAY(SELECT tag_id FROM entry_tags WHERE entry_id = e.id ORDER BY tag_id) AS tags
			FROM time_entries e WHERE e.user_id = ${user}
		`);
		expect(rows).toEqual([{ start, end: now, tags: [firstTag] }]);
	});
});
