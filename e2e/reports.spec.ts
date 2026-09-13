import { accountNow, accountTime, uniqueSuffix } from "./support/data";
import { expect, test } from "./support/fixtures";

// The data here is what the reports are about, not what the tests are about,
// so it is created through the API and only the rendering is driven by hand.

test.describe("the day summary and the month report", () => {
	test("today's summary shows the goal's progress and the day's entries @mobile", async ({ page, nav, api }) => {
		const suffix = uniqueSuffix();
		const bucket = await api.createBucket();
		const goal = await api.createGoal({ bucketIds: [bucket.Id], minimumSeconds: 3600, name: `Daily ${suffix}` });
		await api.createEntry({ bucketId: bucket.Id, startTime: accountTime(0, 9, 0), endTime: accountTime(0, 10, 30), description: `Morning ${suffix}` });

		await nav.open("/dashboard");
		await nav.to("Day Summary");
		await expect(page).toHaveURL(new RegExp(`/day/${accountNow().toISODate()}$`));
		await expect(page.getByText(accountNow().toFormat("cccc, LLLL d, yyyy"))).toBeVisible();

		// The goal card carries the time logged against it today.
		await expect(page.getByText(goal.Name)).toBeVisible();
		await expect(page.getByText("1:30:00").first()).toBeVisible();
		await expect(page.getByText("Goal Progress")).toBeVisible();

		await expect(page.getByText(`Morning ${suffix}`)).toBeVisible();
	});

	test("a late-evening entry lands on the account's day, not the UTC day", async ({ page, nav, api }) => {
		// 23:00 in New York is 03:00 or 04:00 UTC the next day. If any part of
		// the read path used the wrong zone, this entry would show up a day late.
		const suffix = uniqueSuffix();
		const bucket = await api.createBucket();
		await api.createEntry({ bucketId: bucket.Id, startTime: accountTime(1, 23, 0), endTime: accountTime(1, 23, 30), description: `Late ${suffix}` });

		const yesterday = accountNow().minus({ days: 1 });
		await nav.open(`/day/${yesterday.toISODate()}`);
		await expect(page.getByText(yesterday.toFormat("cccc, LLLL d, yyyy"))).toBeVisible();
		await expect(page.getByText(`Late ${suffix}`)).toBeVisible();
		await expect(page.getByText("30:00").first()).toBeVisible();

		await page.getByRole("button", { name: "Next day" }).click();
		await expect(page.getByText(accountNow().toFormat("cccc, LLLL d, yyyy"))).toBeVisible();
		await expect(page.getByText(`Late ${suffix}`)).toHaveCount(0);
	});

	test("the month report renders bucket totals and the goal completion calendar", async ({ page, nav, api }) => {
		const suffix = uniqueSuffix();
		const bucket = await api.createBucket({ name: `Monthly ${suffix}` });
		await api.createGoal({ bucketIds: [bucket.Id], minimumSeconds: 1800 });
		await api.createEntry({ bucketId: bucket.Id, startTime: accountTime(0, 8, 0), endTime: accountTime(0, 10, 0) });

		await nav.open("/dashboard");
		await nav.to("Month Report");

		// Everything on this page is client-only and waits for the account
		// timezone, so the month heading is the first sign it is ready.
		await expect(page.getByText(accountNow().toFormat("LLLL yyyy"))).toBeVisible();
		await expect(page.getByText("Bucket Summaries")).toBeVisible();
		await expect(page.getByText(bucket.Name)).toBeVisible();
		await expect(page.getByText("Hours Total").first()).toBeVisible();

		await expect(page.getByText("Goal Completion Calendar")).toBeVisible();
		await expect(page.getByText(/Average Goal Completion: \d+\.\d\d%/)).toBeVisible();

		// The calendar links each day to its summary.
		await page.getByRole("button", { name: "Previous month" }).click();
		await expect(page.getByText(accountNow().minus({ months: 1 }).toFormat("LLLL yyyy"))).toBeVisible();
	});
});
