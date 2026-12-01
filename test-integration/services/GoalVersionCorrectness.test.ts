import { DateTime } from "luxon";
import { afterEach, expect, it, vi } from "vitest";
import { resolve } from "../helpers/container";
import { createBucket, createEntry, createGoal, createUser } from "../helpers/factories";

// Brought over from hackathon/2026-11-30/explore-correctness: the goal-version
// and duplicate-link cases (COR-2, COR-7, COR-10).

const HOUR = 3600;
const DAY = "2024-04-08";
const ZONE = "America/New_York";
const at = (iso: string) => DateTime.fromISO(iso, { zone: ZONE }).toSeconds();

const goalInput = {
	name: "Reading",
	code: "READ",
	color: "#336699",
	weight: 1,
	favorite: false,
	goalRanges: [{ Minimum: HOUR, Maximum: null, TimeType: "all_days" as const }],
};

afterEach(() => vi.restoreAllMocks());

it("COR-2: a bucket listed twice toward one goal only contributes its logged seconds once", async () => {
	const user = await createUser();
	const bucketId = await createBucket(user.id);
	vi.spyOn(Date, "now").mockReturnValue(at(`${DAY}T09:00`) * 1000);
	expect(await resolve("goalService").createGoal(user.id, { ...goalInput, buckets: [bucketId, bucketId] })).toMatchObject({ success: true });
	await createEntry(user.id, { bucketId, startTime: at(`${DAY}T10:00`), endTime: at(`${DAY}T10:30`) });

	const day = await resolve("compositeService").getDayComposite(user.id, DAY);
	expect.soft(day.goalStatuses[0]?.duration).toBe(1800);
	expect.soft(day.dayPercentage).toBe(50);
});

it("COR-7: a goal edit crossing midnight changes versions at one instant", async () => {
	const user = await createUser();
	const bucketId = await createBucket(user.id);
	const goalId = await createGoal(user.id, { bucketIds: [bucketId], name: "Before edit" });
	const goals = resolve("goalService");
	const repo = resolve("goalRepository");
	const endOfDay = at(`${DAY}T23:59:59`);
	const clock = vi.spyOn(Date, "now").mockReturnValue(endOfDay * 1000);
	const originalEnd = repo.endGoalPeriods.bind(repo);
	vi.spyOn(repo, "endGoalPeriods").mockImplementationOnce(async (id, endTime) => {
		const closed = await originalEnd(id, endTime);
		clock.mockReturnValue((endOfDay + 1) * 1000);
		return closed;
	});

	expect(await goals.updateGoal(user.id, goalId, { ...goalInput, buckets: [bucketId] })).toMatchObject({ success: true });

	const before = await goals.getActiveGoalsWithRelations(user.id, endOfDay - 1);
	const cutoff = await goals.getActiveGoalsWithRelations(user.id, endOfDay);
	const after = await goals.getActiveGoalsWithRelations(user.id, endOfDay + 1);
	expect(before.map((goal) => goal.name)).toEqual(["Before edit"]);
	expect(after.map((goal) => goal.name)).toEqual(["Reading"]);
	expect(cutoff).toHaveLength(1);
});

it("COR-10: a scheduled day override still applies after editing the goal", async () => {
	const user = await createUser();
	const bucketId = await createBucket(user.id);
	const goalId = await createGoal(user.id, { bucketIds: [bucketId] });
	const tomorrow = "2024-04-09";
	vi.spyOn(Date, "now").mockReturnValue(at(`${DAY}T10:00`) * 1000);

	const override = await resolve("goalOverrideService").createOverride(user.id, {
		timeGoalId: goalId, date: tomorrow, minimum: 1800, maximum: null, reason: "Travel",
	});
	expect(override).toMatchObject({ success: true });
	const input = { ...goalInput, buckets: [bucketId] };
	expect(await resolve("goalService").updateGoal(user.id, goalId, input)).toMatchObject({ success: true });
	await createEntry(user.id, { bucketId, startTime: at(`${tomorrow}T10:00`), endTime: at(`${tomorrow}T10:30`) });

	const day = await resolve("compositeService").getDayComposite(user.id, tomorrow);
	expect.soft(day.goalStatuses[0]).toMatchObject({ name: input.name, min: 1800, overrideReason: "Travel" });
	expect.soft(day.dayPercentage).toBe(100);
});
