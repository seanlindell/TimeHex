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

	test("the override form opened from a day summary offers the goal that scored the day, after its code changed", async ({ page, nav, request, api }) => {
		// Review pass 2: the server accepts an override only on the version that
		// scored its day, so the form has to offer that version. Today, after an
		// edit, that is the new version; on a past day it is whatever the day's
		// record lists (covered against the database in GoalOverridePastDay).
		const suffix = uniqueSuffix();
		const bucket = await api.createBucket({ name: `FormBucket ${suffix}` });
		const goal = await api.createGoal({ bucketIds: [bucket.Id], minimumSeconds: 7200, name: `FormGoal ${suffix}` });
		const renamed = `FormGoal Edited ${suffix}`;
		const edited = await request.post("/api/goal/edit", {
			data: {
				id: goal.Id,
				name: renamed,
				code: "ZQX",
				color: goal.Color,
				weight: goal.Weight,
				favorite: goal.Favorite,
				buckets: [bucket.Id],
				goalRanges: [{ Minimum: 7200, Maximum: null, TimeType: "all_days" }],
			},
		});
		expect((await edited.json()).Success).toBe(true);
		const todayIso = accountNow().toISODate()!;

		await nav.open(`/day/${todayIso}`);
		await page.getByRole("link", { name: "Create Goal Override" }).click();
		await expect(page).toHaveURL(new RegExp(`/goaloverride\\?date=${todayIso}$`));
		await page.getByRole("combobox", { name: "Goal" }).click();
		await page.getByRole("option", { name: renamed }).click();
		await page.getByRole("textbox", { name: "Reason" }).fill("Short day");
		await page.getByRole("button", { name: "Save" }).click();
		await expect(page).toHaveURL(new RegExp(`/day/${todayIso}$`));

		const day = (await (await request.get(`/api/composite/day?date=${todayIso}`)).json()) as {
			goalStatuses: { name: string; overrideReason: string | null }[];
		};
		expect(day.goalStatuses.find((status) => status.name === renamed)?.overrideReason).toBe("Short day");
	});
});

