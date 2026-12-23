import { beforeEach, describe, expect, it } from "vitest";
import { resolve } from "../helpers/container";
import { createBucket, createGoal, createUser, type TestUser } from "../helpers/factories";

/** A goal can't be put on an archived bucket, but keeps one it already had (#318). */
describe("goals and archived buckets", () => {
	const goalService = resolve("goalService");
	const bucketService = resolve("bucketService");

	let user: TestUser;
	let live: number;
	let archived: number;

	const input = (buckets: number[], name = "Focus") => ({
		name,
		code: "FOC",
		color: "#4f46e5",
		weight: 1,
		favorite: false,
		buckets,
		goalRanges: [{ Minimum: 3600, Maximum: null, TimeType: "all_days" }],
	});

	/** The account's only live goal, with its buckets in id order. */
	async function currentGoal() {
		const goals = await goalService.getActiveGoals(user.id);
		expect(goals).toHaveLength(1);
		const goal = await goalService.getGoalById(goals[0]!.Id, user.id);
		return { id: goal!.Id, name: goal!.Name, buckets: goal!.Buckets.toSorted((a, b) => a - b) };
	}

	beforeEach(async () => {
		user = await createUser();
		live = await createBucket(user.id);
		archived = await createBucket(user.id, { name: "Old work", deleted: true });
	});

	it("refuses a new goal on an archived bucket until it is restored", async () => {
		const refused = await goalService.createGoal(user.id, input([live, archived]));
		expect(refused.success).toBe(false);
		expect(refused.error).toContain("\"Old work\" was deleted");
		expect(await goalService.getActiveGoals(user.id)).toEqual([]);

		await bucketService.restoreBucket(archived, user.id);
		expect(await goalService.createGoal(user.id, input([live, archived]))).toEqual({ success: true, error: null });
	});

	it("refuses an edit that adds one, leaving the goal as it was", async () => {
		const goalId = await createGoal(user.id, { bucketIds: [live], name: "Before" });

		expect((await goalService.updateGoal(user.id, goalId, input([live, archived]))).success).toBe(false);
		expect(await currentGoal()).toEqual({ id: goalId, name: "Before", buckets: [live] });
	});

	it("still edits a goal whose bucket was archived later, version after version", async () => {
		const goalId = await createGoal(user.id, { bucketIds: [live, archived] });

		expect((await goalService.updateGoal(user.id, goalId, input([live, archived], "Second"))).success).toBe(true);
		const second = await currentGoal();
		expect(second).toMatchObject({ name: "Second", buckets: [live, archived] });

		// Once taken off the goal it is like any other archived bucket.
		expect((await goalService.updateGoal(user.id, second.id, input([live], "Third"))).success).toBe(true);
		const third = await currentGoal();
		expect((await goalService.updateGoal(user.id, third.id, input([live, archived], "Fourth"))).success).toBe(false);
		expect(await currentGoal()).toEqual({ id: third.id, name: "Third", buckets: [live] });
	});
});
