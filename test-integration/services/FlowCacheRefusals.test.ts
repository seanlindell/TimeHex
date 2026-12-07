import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import { resolve } from "../helpers/container";
import { query } from "../helpers/database";
import { createBucket, createEntry, createGoal, createTag, createUser } from "../helpers/factories";

const flow = resolve("flowService");
const now = Date.parse("2024-03-06T12:00Z") / 1000;
const start = now - 24 * 3600;
const historicalDay = "2024-03-05";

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

	it.each(["start", "split", "stop"] as const)("a stale %s leaves the closed day and its goal instances cached", async (operation) => {
		await createGoal(user, { bucketIds: [firstBucket] });
		await createEntry(user, { bucketId: firstBucket, startTime: start - 3600, endTime: start });
		const cachedRows = () => query<{ id: number; goal_instance: number }>(sql`
			SELECT d.id, g.id AS goal_instance
			FROM day_records d JOIN day_record_goal_instances g ON g.day_record_id = d.id
			WHERE d.user_id = ${user} AND d.date = ${historicalDay}
		`);
		await resolve("dayRecordService").getDayRecordsForRange(user, historicalDay, historicalDay);
		const before = await cachedRows();
		expect(before).toHaveLength(1);

		const expectedStartTime = start - 60;
		const cut = start + 3600;
		const attempts = {
			start: () => flow.newFlow(user, { timeBucketId: firstBucket, expectedStartTime }),
			split: () => flow.splitFlow(user, { splitTimestamp: cut, expectedStartTime }),
			stop: () => flow.stopFlow(user, { endTime: cut, expectedStartTime }),
		};

		expect(await attempts[operation]()).toBe(false);
		expect(await flow.getCurrentFlow(user)).toMatchObject({ StartTime: start, Tags: [firstTag] });
		const ends = await query(sql`SELECT end_time::float8 AS end FROM time_entries WHERE user_id = ${user}`);
		expect(ends).toEqual([{ end: start }]);
		expect(await cachedRows()).toEqual(before);
	});
});
