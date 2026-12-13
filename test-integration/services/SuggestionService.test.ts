import { describe, expect, it, vi } from "vitest";
import { DateTime } from "luxon";
import { resolve } from "../helpers/container";
import { createBucket, createFlow, createGoal, createUser } from "../helpers/factories";
import { openSeparateConnection } from "../helpers/database";

describe("SuggestionService", () => {
	it("keeps elapsed time when another device banks the flow between reads", async () => {
		const user = await createUser({ timezone: "America/New_York" });
		const bucketId = await createBucket(user.id);
		await createGoal(user.id, { bucketIds: [bucketId], ranges: [{ minimum: 3600, maximum: null, timeType: "all_days" }] });
		const now = DateTime.utc().startOf("day").plus({ hours: 12 });
		const end = now.toUnixInteger();
		await createFlow(user.id, { bucketId, startTime: end - 1800 });
		const other = await openSeparateConnection();
		const entries = resolve("entryRepository");
		const read = entries.getEntriesWithBucketOverlappingRange.bind(entries);
		const spy = vi.spyOn(entries, "getEntriesWithBucketOverlappingRange").mockImplementationOnce(async (...args) => {
			const result = await read(...args);
			// Commit atomically on a connection outside the reader's snapshot.
			await other.query("BEGIN");
			await other.query("INSERT INTO time_entries (user_id, time_bucket_id, start_time, end_time) VALUES ($1, $2, $3, $4)", [user.id, bucketId, end - 1800, end]);
			await other.query("DELETE FROM time_flows WHERE user_id = $1", [user.id]);
			await other.query("COMMIT");
			return result;
		});
		const clock = vi.spyOn(DateTime, "now").mockReturnValue(now);
		try {
			const result = await resolve("suggestionService").getWhatNext(user.id, 30);
			expect(result.Goals[0]?.Duration).toBe(1800);
			expect(result.RunningBucketId).toBe(bucketId);
		} finally {
			spy.mockRestore();
			clock.mockRestore();
			await other.end();
		}
		// A subsequent request sees the banked entry and no flow, with no loss.
		const nextClock = vi.spyOn(DateTime, "now").mockReturnValue(now);
		try {
			const result = await resolve("suggestionService").getWhatNext(user.id, 30);
			expect(result.Goals[0]?.Duration).toBe(1800);
			expect(result.RunningBucketId).toBeNull();
		} finally {
			nextClock.mockRestore();
		}
	});
});
