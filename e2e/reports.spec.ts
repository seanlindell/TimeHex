import { accountNow, accountTime, accountToday, uniqueSuffix } from "./support/data";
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

	test("the widest day and month headings fit a phone without a horizontal scroll @mobile", async ({ page, nav }) => {
		// "Wednesday," and "September" are the longest names, and a word cannot
		// wrap. Anything wider than the phone — a heading, or the day's donut at
		// its server-rendered desktop size — widens the whole page, the sticky
		// header with it, and the account menu drifts out of reach: that is how
		// this suite failed on CI on Wednesday, September 30, and on no other day.
		// 360px is the narrow end of common phones; it also overflows with the
		// host's fonts, where the 393px Pixel width only does with CI's wider ones.
		await page.setViewportSize({ width: 360, height: 800 });
		const fitsTheViewport = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);

		await nav.open("/day/2026-09-30");
		await expect(page.getByRole("heading", { level: 1, name: "Wednesday, September 30, 2026" })).toBeVisible();
		await fitsTheViewport();

		await page.evaluate(() => {
			sessionStorage.setItem("monthlyReportCurrentMonth", "9");
			sessionStorage.setItem("monthlyReportCurrentYear", "2026");
		});
		await nav.open("/monthreport");
		await expect(page.getByRole("heading", { level: 2, name: "September 2026" })).toBeVisible();
		await fitsTheViewport();
	});

	test("the day's donut switches size where its placeholder does, whatever the browser's font size", async ({ page, nav, api }) => {
		// Tailwind's md is 48rem, and in a media query a rem is the browser's
		// default font size. At 20px that is 960px, so an 800px window gets the
		// small placeholder; a chart switching at 768px drew itself large there,
		// and everything below it moved once it appeared.
		const cdp = await page.context().newCDPSession(page);
		await cdp.send("Page.setFontSizes", { fontSizes: { standard: 20 } });
		await page.setViewportSize({ width: 800, height: 900 });

		const bucket = await api.createBucket();
		await api.createEntry({ bucketId: bucket.Id, startTime: accountTime(0, 9, 0), endTime: accountTime(0, 10, 0) });

		// The placeholder the server rendered, as it lays out before any script runs.
		await cdp.send("Emulation.setScriptExecutionDisabled", { value: true });
		await page.goto(`/day/${accountToday()}`);
		expect(await page.evaluate(() => matchMedia("(min-width: 48rem)").matches), "the larger font did not move the breakpoint").toBe(false);
		const placeholder = await page.locator("main [class~='h-[150px]']").boundingBox();
		expect(placeholder?.height, "the server-rendered placeholder").toBe(150);

		// And the chart that replaces it, the same height.
		await cdp.send("Emulation.setScriptExecutionDisabled", { value: false });
		await nav.open(`/day/${accountToday()}`);
		const donut = page.locator("main canvas");
		await expect(donut).toBeVisible();
		await expect.poll(async () => (await donut.boundingBox())?.height).toBe(placeholder?.height);
	});
});
