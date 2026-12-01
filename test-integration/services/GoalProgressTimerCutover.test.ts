import { DateTime } from "luxon";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resolve } from "../helpers/container";
import { createBucket, createFlow, createGoal, createUser } from "../helpers/factories";

afterEach(() => vi.restoreAllMocks());

describe("goal progress timer cutover", () => {
	it("SQL-1: goal progress retains elapsed time when a timer is banked between reads", async () => {
		const now = DateTime.fromISO("2026-10-06T12:00:00Z").toSeconds();
		vi.spyOn(Date, "now").mockReturnValue(now * 1000);
		const user = await createUser();
		const bucket = await createBucket(user.id);
		const goal = await createGoal(user.id, { bucketIds: [bucket] });
		await createFlow(user.id, { bucketId: bucket, startTime: now - 3600 });
		const flows = resolve("flowService");
		const goals = resolve("goalService");
		const entries = resolve("entryRepository");
		const readEntries = entries.getEntriesWithBucketOverlappingRange.bind(entries);
		let finishRead!: () => void;
		const entriesRead = new Promise<void>((done) => { finishRead = done; });
		// Stop on a separate request's async context, outside the read transaction.
		const stopped = entriesRead.then(() => flows.stopFlow(user.id, { endTime: now }));
		vi.spyOn(entries, "getEntriesWithBucketOverlappingRange").mockImplementationOnce(async (...args) => {
			const snapshot = await readEntries(...args);
			expect(snapshot).toHaveLength(0);
			finishRead();
			expect(await stopped).toBe(true);
			return snapshot;
		});

		const during = await goals.getProgress(user.id);
		const after = await goals.getProgress(user.id);
		expect(after).toMatchObject([{ GoalId: goal, Duration: 3600 }]);
		expect(during).toMatchObject([{ GoalId: goal, Duration: 3600 }]);
	});

	it("SQL-1: the completion series retains elapsed time when a timer is banked between reads", async () => {
		const now = DateTime.fromISO("2026-10-06T12:00:00Z").toSeconds();
		vi.spyOn(Date, "now").mockReturnValue(now * 1000);
		const user = await createUser({ percentageCalculationType: "weight_per_goal" });
		const bucket = await createBucket(user.id);
		await createGoal(user.id, { bucketIds: [bucket] });
		await createFlow(user.id, { bucketId: bucket, startTime: now - 3600 });
		const flows = resolve("flowService");
		const percentages = resolve("percentageService");
		const entries = resolve("entryRepository");
		const readEntries = entries.getEntriesWithBucketOverlappingRange.bind(entries);
		let finishRead!: () => void;
		const entriesRead = new Promise<void>((done) => { finishRead = done; });
		const stopped = entriesRead.then(() => flows.stopFlow(user.id, { endTime: now }));
		vi.spyOn(entries, "getEntriesWithBucketOverlappingRange").mockImplementationOnce(async (...args) => {
			const snapshot = await readEntries(...args);
			expect(snapshot).toHaveLength(0);
			finishRead();
			expect(await stopped).toBe(true);
			return snapshot;
		});

		const during = await percentages.getTodayGoalCompletionSeries(user.id);
		const after = await percentages.getTodayGoalCompletionSeries(user.id);
		expect(after.at(-1)?.Completion).toBe(100);
		expect(during).toEqual(after);
	});
});
