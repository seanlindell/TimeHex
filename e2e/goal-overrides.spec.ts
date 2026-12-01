import { accountNow, uniqueSuffix } from "./support/data";
import { expect, test } from "./support/fixtures";

/**
 * Brought over from hackathon/2026-11-30/explore-usage (USE-2): a goal
 * override survives an edit of its goal, which versions the goal.
 */
test.describe("goal overrides across a goal edit", () => {
	test("USE-2: editing a goal preserves its goal overrides for today and future dates", async ({ request, api }) => {
		const suffix = uniqueSuffix();
		const bucket = await api.createBucket({ name: `OvBucket ${suffix}` });
		const goal = await api.createGoal({ bucketIds: [bucket.Id], minimumSeconds: 7200, name: `OvGoal ${suffix}` });
		const todayIso = accountNow().toISODate()!;

		const createOv = await request.post("/api/goaloverride/create", {
			data: {
				timeGoalId: goal.Id,
				date: todayIso,
				minimum: 600,
				maximum: 1800,
				reason: "Short test day",
			},
		});
		expect((await createOv.json()).Success).toBe(true);

		// Rename the goal (creates a new version row and closes the old goal's period).
		const editGoal = await request.post("/api/goal/edit", {
			data: {
				id: goal.Id,
				name: `OvGoal Renamed ${suffix}`,
				code: goal.Code,
				color: goal.Color,
				weight: goal.Weight,
				favorite: goal.Favorite,
				buckets: [bucket.Id],
				goalRanges: [{ Id: 0, TimeGoalId: 0, Minimum: 7200, Maximum: null, TimeType: "all_days" }],
			},
		});
		expect((await editGoal.json()).Success).toBe(true);

		const dayComposite = (await (await request.get(`/api/composite/day?date=${todayIso}`)).json()) as {
			goalStatuses: { name: string; min: number | null; max: number | null; overrideReason: string | null }[];
		};
		const status = dayComposite.goalStatuses.find((item) => item.name === `OvGoal Renamed ${suffix}`);

		// Bug: the override stayed attached to the closed goal version id and vanished.
		expect(status?.overrideReason).toBe("Short test day");
		expect(status?.min).toBe(600);
		expect(status?.max).toBe(1800);
	});
});
