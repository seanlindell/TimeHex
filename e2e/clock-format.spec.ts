import type { Page } from "@playwright/test";
import { accountNow, accountTime, uniqueSuffix } from "./support/data";
import { expect, test } from "./support/fixtures";

/**
 * The account's 12-hour / 24-hour setting (#356), on each kind of place a time
 * of day is shown or typed. Every browser here asks for US English unless a
 * test says otherwise, so 24-hour is the choice that shows.
 */

/** The hour the entry form's Start Time field shows, and its AM/PM part when it has one. */
function startField(page: Page) {
	const field = page.getByText("Start Time", { exact: true }).locator("xpath=ancestor::*[.//*[@role='spinbutton']][1]");
	return {
		hour: field.getByRole("spinbutton", { name: /^hour/ }),
		period: field.getByRole("spinbutton", { name: /AM|PM/ }),
	};
}

/** The day strip's picture, with the hours under it. */
function strip(page: Page) {
	return page.getByText(/^Timeline of /).locator("xpath=following-sibling::div");
}

test.describe("the clock setting", () => {
	// The worker's other tests read times on the clock a new account has.
	test.afterEach(async ({ api }) => {
		await api.setClockFormat("automatic");
	});

	test("choosing 24-hour changes the entry list, the time fields and Entry Query, and Automatic changes them back", async ({ page, nav, api }) => {
		const description = `Clock ${uniqueSuffix()}`;
		const bucket = await api.createBucket();
		const startTime = accountTime(1, 15, 5);
		const id = await api.createEntry({ bucketId: bucket.Id, startTime, endTime: accountTime(1, 16, 10), description });
		const yesterday = accountNow().minus({ days: 1 });
		const row = page.getByRole("link").filter({ hasText: description });

		async function choose(option: string) {
			await nav.to("Settings");
			await page.getByRole("combobox", { name: "Clock" }).click();
			await page.getByRole("option", { name: option }).click();
			await expect(page.getByText("You have unsaved changes.")).toBeVisible();
			await page.getByRole("button", { name: "Save", exact: true }).click();
			await page.waitForURL("**/dashboard");
		}

		await nav.open(`/day/${yesterday.toISODate()}`);
		await expect(row).toContainText("3:05 PM");
		await expect(strip(page)).toContainText("6p");
		await expect(page.getByText(/^Timeline of /)).toContainText("to 4:10 PM.");

		await choose("24-hour (15:05)");
		// Without a reload: the page's copy of the settings was refreshed.
		await nav.to("Entry Query");
		await expect(startField(page).period).toHaveCount(0);

		await nav.open(`/day/${yesterday.toISODate()}`);
		await expect(row).toContainText("15:05");
		await expect(row).toContainText("16:10");
		await expect(strip(page)).toContainText("18:00");
		await expect(strip(page)).not.toContainText("6p");
		await expect(page.getByText(/^Timeline of /)).toContainText("to 16:10.");
		await expect(row).not.toContainText("PM");

		await nav.open(`/entry/${id}`);
		await expect(startField(page).hour).toHaveText("15");
		await expect(startField(page).period).toHaveCount(0);
		// Typed on that clock, it is stored as that instant.
		await startField(page).hour.press("ArrowDown");
		await expect(startField(page).hour).toHaveText("14");
		await page.getByRole("button", { name: "Save", exact: true }).click();
		await page.waitForURL((url) => !url.pathname.startsWith("/entry/"));

		await nav.open(`/day/${yesterday.toISODate()}`);
		await expect(row).toContainText("14:05");

		// The filters' month may not reach back to yesterday, so its answer is given.
		await page.route("**/api/query/custom?**", (route) => route.fulfill({
			json: {
				Query: [{
					Id: id, StartTime: startTime, EndTime: startTime + 3600, Description: description, Tags: [],
					TimeBucketId: bucket.Id, TimeBucketName: bucket.Name, TimeBucketCode: bucket.Code, TimeBucketColor: bucket.Color,
				}],
				EntryCount: 1, TotalDuration: 3600, FormattedDuration: "01:00:00",
			},
		}));
		await nav.open("/entryquery");
		await page.getByRole("button", { name: "Query", exact: true }).click();
		await page.getByRole("button", { name: "All Entries in Query" }).click();
		await expect(row).toContainText(`${yesterday.setLocale("en-US").toFormat("LLL d, yyyy")}, 15:05 → `);

		await choose("Automatic");
		await nav.open(`/entry/${id}`);
		await expect(startField(page).hour).toHaveText("2");
		await expect(startField(page).period).toHaveText("PM");
	});

	test("a time field typed on the 12-hour clock keeps the afternoon", async ({ page, nav, api }) => {
		await api.setClockFormat("12_hour");
		const bucket = await api.createBucket();
		const id = await api.createEntry({ bucketId: bucket.Id, startTime: accountTime(1, 0, 5), endTime: accountTime(1, 0, 30) });

		await nav.open(`/entry/${id}`);
		await expect(startField(page).hour).toHaveText("12");
		await expect(startField(page).period).toHaveText("AM");
	});

	test("a change made in another tab changes how an open time field reads what is typed", async ({ page, nav, api }) => {
		await api.setClockFormat("12_hour");
		const bucket = await api.createBucket();
		const id = await api.createEntry({ bucketId: bucket.Id, startTime: accountTime(1, 9, 5), endTime: accountTime(1, 18, 30) });

		await nav.open(`/entry/${id}`);
		await expect(startField(page).period).toHaveText("AM");

		await api.setClockFormat("24_hour");
		await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
		await expect(startField(page).period).toHaveCount(0);
		await startField(page).hour.click();
		await page.keyboard.type("15");
		await expect(startField(page).hour).toHaveText("15");

		await api.setClockFormat("12_hour");
		await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
		await expect(startField(page).period).toHaveText("PM");
		await startField(page).hour.click();
		await page.keyboard.type("4");
		await expect(startField(page).period).toHaveText("PM");
	});

	// The axis is painted on a canvas, so its text can't be read, only that it was painted again.
	test("a change made in another tab repaints the goal completion chart's axis", async ({ page, nav, api }) => {
		const bucket = await api.createBucket();
		const goal = await api.createGoal({ bucketIds: [bucket.Id], minimumSeconds: 3600 });
		const widgets = await api.getWidgets();
		await api.setWidgets([{ widgetType: "goal-completion-today" }]);
		try {
			await nav.open("/dashboard");
			const painted = () => page.locator("canvas").first().evaluate((canvas) => (canvas as HTMLCanvasElement).toDataURL());
			let before = await painted();
			await expect.poll(async () => {
				const previous = before;
				before = await painted();
				return before === previous;
			}, { intervals: [500], message: "the chart finishes its opening animation" }).toBe(true);

			await api.setClockFormat("24_hour");
			// What a tab does when it is looked at again: the page reads the settings.
			await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
			await expect.poll(painted).not.toBe(before);
		} finally {
			await api.setWidgets(widgets);
			await api.deleteGoal(goal.Id);
		}
	});

	test.describe("the hourly heatmap", () => {
		async function openHeatmap(page: Page) {
			const title = page.getByRole("button", { name: "Hourly Activity Heatmap" });
			if (await title.getAttribute("aria-expanded") !== "true") await title.click();
		}

		test("follows the setting over the browser's locale", async ({ page, nav, api }) => {
			const bucket = await api.createBucket();
			await api.createEntry({ bucketId: bucket.Id, startTime: accountTime(0, 0, 0), endTime: accountTime(0, 0, 0) + 1 });

			await nav.open("/monthreport");
			await openHeatmap(page);
			await expect(page.getByText("3pm", { exact: true })).toBeVisible();

			await api.setClockFormat("24_hour");
			await nav.open("/monthreport");
			await openHeatmap(page);
			await expect(page.getByText("15:00", { exact: true })).toBeVisible();
			await expect(page.getByText("3pm", { exact: true })).toHaveCount(0);
		});

		test.describe("in a German browser", () => {
			test.use({ locale: "de-DE" });

			test("follows the locale under Automatic", async ({ page, nav, api }) => {
				const bucket = await api.createBucket();
				await api.createEntry({ bucketId: bucket.Id, startTime: accountTime(0, 0, 0), endTime: accountTime(0, 0, 0) + 1 });

				await nav.open("/monthreport");
				await openHeatmap(page);
				await expect(page.getByText("15:00", { exact: true })).toBeVisible();
			});
		});
	});
});
