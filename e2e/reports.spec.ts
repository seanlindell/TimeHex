import type { Goal } from "../shared/types/service/Goal";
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

	test("the day summary's arrows and calendar navigate to padded dates, and an unpadded link still opens", async ({ page, nav }) => {
		// An old link or bookmark may carry an unpadded date; the page still reads it.
		await nav.open("/day/2026-7-2");
		await expect(page.getByRole("heading", { level: 1, name: "Thursday, July 2, 2026" })).toBeVisible();

		// Stepping back from a day in the first nine days of a month once landed on
		// /day/2026-7-1, a second URL for a day the sidebar and month calendar call
		// /day/2026-07-01.
		await page.getByRole("button", { name: "Previous day" }).click();
		await expect(page).toHaveURL(/\/day\/2026-07-01$/);
		await expect(page.getByRole("heading", { level: 1, name: "Wednesday, July 1, 2026" })).toBeVisible();

		await page.getByRole("button", { name: "Previous day" }).click();
		await expect(page).toHaveURL(/\/day\/2026-06-30$/);
		await expect(page.getByRole("heading", { level: 1, name: "Tuesday, June 30, 2026" })).toBeVisible();

		await page.getByRole("button", { name: "Next day" }).click();
		await expect(page).toHaveURL(/\/day\/2026-07-01$/);
		await expect(page.getByRole("heading", { level: 1, name: "Wednesday, July 1, 2026" })).toBeVisible();

		await page.getByRole("button", { name: "Calendar", exact: true }).click();
		await page.getByRole("button", { name: "Sunday, July 5, 2026" }).click();
		await expect(page).toHaveURL(/\/day\/2026-07-05$/);
		await expect(page.getByRole("heading", { level: 1, name: "Sunday, July 5, 2026" })).toBeVisible();
	});

	test.describe("in a browser whose time zone skipped a day", () => {
		// Samoa crossed the date line at the end of 2011: in Pacific/Apia,
		// December 29 was followed by December 31. The account's own zone (New
		// York) kept December 30, so the day summary still has that day to show.
		test.use({ timezoneId: "Pacific/Apia" });

		test("the day summary shows that day, and its arrows and calendar reach it", async ({ page, nav }) => {
			await nav.open("/day/2011-12-30");
			// The app offers to move the account to the browser's zone; it stays in
			// New York.
			await page.getByRole("dialog", { name: "Update your timezone?" }).getByRole("button", { name: "Keep current" }).click();
			await expect(page.getByRole("heading", { level: 1, name: "Friday, December 30, 2011" })).toBeVisible();

			await page.getByRole("button", { name: "Next day" }).click();
			await expect(page).toHaveURL(/\/day\/2011-12-31$/);
			await expect(page.getByRole("heading", { level: 1, name: "Saturday, December 31, 2011" })).toBeVisible();

			// Reka UI labels each cell from a Date in the browser's zone, so here the
			// cell showing 30 is labelled "Saturday, December 31, 2011" like the next
			// one. Its value is still December 30, which is what is picked.
			await page.getByRole("button", { name: "Calendar", exact: true }).click();
			await page.getByRole("dialog", { name: "Calendar" }).locator("[data-value='2011-12-30']").click();
			await expect(page).toHaveURL(/\/day\/2011-12-30$/);
			await expect(page.getByRole("heading", { level: 1, name: "Friday, December 30, 2011" })).toBeVisible();

			await page.getByRole("button", { name: "Previous day" }).click();
			await expect(page).toHaveURL(/\/day\/2011-12-29$/);
			// The address changes before the new day renders, so each click waits
			// for the heading of the day it starts from.
			await expect(page.getByRole("heading", { level: 1, name: "Thursday, December 29, 2011" })).toBeVisible();

			await page.getByRole("button", { name: "Next day" }).click();
			await expect(page).toHaveURL(/\/day\/2011-12-30$/);
			await expect(page.getByRole("heading", { level: 1, name: "Friday, December 30, 2011" })).toBeVisible();

			// The goal override form, opened from that day, shows and selects the
			// day it will save.
			await page.getByRole("link", { name: "Create Goal Override" }).click();
			await expect(page).toHaveURL(/\/goaloverride\?date=2011-12-30$/);
			await page.getByRole("button", { name: "Dec 30, 2011" }).click();
			await expect(page.getByRole("gridcell", { selected: true }).locator("[data-value='2011-12-30']")).toBeVisible();
		});
	});

	test("the month report renders bucket totals and the goal completion calendar", async ({ page, nav, api }) => {
		const suffix = uniqueSuffix();
		const bucket = await api.createBucket({ name: `Monthly ${suffix}` });
		await api.createGoal({ bucketIds: [bucket.Id], minimumSeconds: 1800 });
		await api.createEntry({ bucketId: bucket.Id, startTime: accountTime(0, 8, 0), endTime: accountTime(0, 10, 0) });
		// The average covers closed days only, leaving today out (#290), so
		// give the previous month's last day a score.
		const lastMonthEnd = accountNow().startOf("month").minus({ days: 1 }).set({ hour: 8 });
		await api.createEntry({ bucketId: bucket.Id, startTime: lastMonthEnd.toSeconds(), endTime: lastMonthEnd.plus({ hours: 1 }).toSeconds() });

		await nav.open("/dashboard");
		await nav.to("Month Report");

		// Everything on this page is client-only and waits for the account
		// timezone, so the month heading is the first sign it is ready.
		await expect(page.getByRole("heading", { level: 2, name: accountNow().toFormat("LLLL yyyy") })).toBeVisible();
		await expect(page.getByText("Bucket Summaries")).toBeVisible();
		await expect(page.getByText(bucket.Name)).toBeVisible();
		await expect(page.getByText("Hours Total").first()).toBeVisible();

		await expect(page.getByText("Goal Completion Calendar")).toBeVisible();

		// The calendar links each day to its summary.
		await page.getByRole("button", { name: "Previous month" }).click();
		await expect(page.getByRole("heading", { level: 2, name: accountNow().minus({ months: 1 }).toFormat("LLLL yyyy") })).toBeVisible();
		await expect(page.getByText(/Average Goal Completion: \d+\.\d\d%/)).toBeVisible();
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

	test("a day with many goals fits the window beside the sidebar", async ({ page, nav, api }) => {
		// The goal legend once sat on one line that could not wrap, so a few
		// goals pushed the page sideways, most easily at 768px, the narrowest
		// width with the sidebar. The long name has no space to break at.
		const bucket = await api.createBucket();
		const goals: Goal[] = [];
		try {
			for (let i = 0; i < 8; i++) {
				goals.push(await api.createGoal({ bucketIds: [bucket.Id], minimumSeconds: 3600, name: `Learning${i} ${uniqueSuffix()}` }));
			}
			goals.push(await api.createGoal({ bucketIds: [bucket.Id], minimumSeconds: 3600, name: `Un${"broken".repeat(6)}${uniqueSuffix()}` }));

			for (const width of [768, 1024, 1280]) {
				await page.setViewportSize({ width, height: 800 });
				await nav.open(`/day/${accountToday()}`);
				await expect(page.getByText("Time Tracked:")).toBeVisible();
				await expect(page.getByText("Learning7", { exact: true })).toBeVisible();
				expect(await page.evaluate(() => document.documentElement.scrollWidth), `the page at ${width}px`).toBeLessThanOrEqual(width);
			}
		} finally {
			for (const goal of goals) await api.deleteGoal(goal.Id);
		}
	});

	// Tailwind's md is 48rem, and in a media query a rem is the browser's
	// default font size, so where md starts moves with that setting.
	for (const { fontSize, width, md, why } of [
		// 960px: an 800px window is below md and gets the small placeholder,
		// where a chart switching at 768px drew itself large, and everything
		// below it moved once it appeared.
		{ fontSize: 20, width: 800, md: false, why: "the larger font did not move md past the window" },
		// 432px (Chrome's "Very small"): md brings the sidebar, and the large
		// donut no longer fits beside it, so both it and its placeholder are
		// capped at the room there is. Only the donut is measured: the rest of
		// the page's md layout (a card in its header) is wider than this window
		// too, donut or not.
		{ fontSize: 9, width: 432, md: true, why: "the smaller font did not bring md down to the window" },
	]) {
		test(`the day's donut takes its placeholder's size with a ${fontSize}px default font in a ${width}px window`, async ({ page, nav, api }) => {
			const cdp = await page.context().newCDPSession(page);
			await cdp.send("Page.setFontSizes", { fontSizes: { standard: fontSize } });
			await page.setViewportSize({ width, height: 900 });
			const expectInTheWindow = (box: { x: number; width: number } | null, what: string) => {
				expect(box, `no ${what}`).not.toBeNull();
				expect(box!.x, `the ${what} starts left of the window`).toBeGreaterThanOrEqual(0);
				expect(box!.x + box!.width, `the ${what} runs past the window`).toBeLessThanOrEqual(width);
			};

			const bucket = await api.createBucket();
			await api.createEntry({ bucketId: bucket.Id, startTime: accountTime(0, 9, 0), endTime: accountTime(0, 10, 0) });

			// The placeholder the server rendered, as it lays out before any script runs.
			await cdp.send("Emulation.setScriptExecutionDisabled", { value: true });
			await page.goto(`/day/${accountToday()}`);
			expect(await page.evaluate(() => matchMedia("(min-width: 48rem)").matches), why).toBe(md);
			const placeholder = await page.locator("main [class~='aspect-square']").boundingBox();
			expectInTheWindow(placeholder, "server-rendered placeholder");
			if (!md) expect(placeholder!.height, "the server-rendered placeholder").toBe(150);

			// And the chart that replaces it, the same size.
			await cdp.send("Emulation.setScriptExecutionDisabled", { value: false });
			await nav.open(`/day/${accountToday()}`);
			const donut = page.locator("main canvas");
			await expect(donut).toBeVisible();
			await expect.poll(async () => Math.abs(((await donut.boundingBox())?.height ?? 0) - placeholder!.height)).toBeLessThanOrEqual(1);
			expectInTheWindow(await donut.boundingBox(), "donut");
		});
	}

	test("the entry query's charts stay drawable in a very narrow box", async ({ page, nav, api }) => {
		// At a 48px default font a 320px window leaves the charts about 20px
		// across. The donut is capped at its box's width, but never below its
		// small size, where it could not be drawn at all; the bar chart fills its
		// box across, so its height stays the breakpoint's.
		const cdp = await page.context().newCDPSession(page);
		await cdp.send("Page.setFontSizes", { fontSizes: { standard: 48 } });
		await page.setViewportSize({ width: 320, height: 900 });
		const description = `Bars ${uniqueSuffix()}`;
		const bucket = await api.createBucket();
		await api.createEntry({ bucketId: bucket.Id, startTime: accountTime(0, 9, 0), endTime: accountTime(0, 10, 0), description });

		await nav.open("/entryquery");
		await page.getByLabel("Description").fill(description);
		await page.getByRole("button", { name: "Query" }).click();
		await expect(page.getByText("Total Entries:")).toContainText("1");
		const chart = page.locator("main canvas");
		await expect(chart).toBeVisible();
		await expect.poll(async () => (await chart.boundingBox())?.height, { message: "the donut" }).toBe(150);

		await page.getByRole("combobox", { name: "Chart Type" }).click();
		await page.getByRole("option", { name: "Bar" }).click();
		await expect.poll(async () => (await chart.boundingBox())?.height, { message: "the bar chart" }).toBe(150);
	});
});
