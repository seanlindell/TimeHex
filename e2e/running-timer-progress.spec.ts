import { accountNow, uniqueSuffix } from "./support/data";
import { expect, test } from "./support/fixtures";

// #290: the Goals widget, the day summary and the calendar's today cell count
// the running timer, as the completion chart and goal/progress already did,
// and the calendar shows today's unfinished goals as in progress, not missed.

test("the Goals widget, the day summary and today's calendar cell count the running timer @mobile", async ({ page, nav, api, isMobile }) => {
	const suffix = uniqueSuffix();
	const timed = await api.createBucket({ name: `Timed ${suffix}` });
	const idle = await api.createBucket({ name: `Idle ${suffix}` });
	// Met by the timer alone.
	const met = await api.createGoal({ bucketIds: [timed.Id], minimumSeconds: 3600, name: `Met ${suffix}` });
	// Nothing logged on it today: in progress, not failed.
	const open = await api.createGoal({ bucketIds: [idle.Id], minimumSeconds: 36_000, name: `Open ${suffix}` });

	const widgets = await api.getWidgets();
	await api.setWidgets([{ widgetType: "goals-progress", config: null }]);
	// 61 minutes, so "1h 1m" or a little more by the time each screen reads it.
	await api.startFlow({ bucketId: timed.Id, startTime: Math.floor(Date.now() / 1000) - 61 * 60 });

	try {
		const timerTime = /1h [1-9]m/;

		await nav.open("/dashboard");
		const widgetBlock = page.getByText(met.Name, { exact: true }).locator("xpath=..");
		await expect(widgetBlock).toContainText(timerTime);

		await nav.open(`/day/${accountNow().toISODate()}`);
		const dayBlock = page.getByText(met.Name, { exact: true }).locator("xpath=..");
		await expect(dayBlock).toContainText(timerTime);

		await nav.open("/dashboard");
		await nav.to("Month Report");
		await expect(page.getByRole("heading", { level: 2, name: accountNow().toFormat("LLLL yyyy") })).toBeVisible();
		const todayCell = page.getByRole("link").filter({ hasText: accountNow().toFormat("cccc, LLLL d, yyyy") });
		// A phone's cell has a mark per goal instead of the times.
		await expect(todayCell).toContainText(isMobile ? `${met.Code} met` : new RegExp(`${met.Code} .*1h [1-9]m met`));
		await expect(todayCell).toContainText(isMobile ? `${open.Code} in progress` : new RegExp(`${open.Code} .*0m in progress`));
	}
	finally {
		await api.discardFlow(timed.Id);
		await api.setWidgets(widgets);
	}
});
