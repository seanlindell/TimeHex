import { accountNow } from "./support/data";
import { expect, test, type Page } from "./support/fixtures";

test.use({ timezoneId: "Pacific/Apia" });

test.beforeEach(async ({ page }) => {
	// Keep the fixture account in New York while the browser is in Apia.
	await page.addInitScript(() => localStorage.setItem("timehex.dismissedTimezone", "Pacific/Apia"));
});

test("TZ-2: the month grid includes dates skipped only by the browser's timezone", async ({ page, nav }) => {
	await page.addInitScript(() => {
		sessionStorage.setItem("monthlyReportCurrentYear", "2011");
		sessionStorage.setItem("monthlyReportCurrentMonth", "12");
	});

	await nav.open("/day/2011-12-30");
	await expect(page.getByRole("heading", { name: "Friday, December 30, 2011" })).toBeVisible();
	// Distinguish the final two records so a shifted score cannot pass.
	await page.route("**/api/record/days?*", async route => {
		const query = new URL(route.request().url()).searchParams;
		expect(query.get("startDate")).toBe("2011-11-27");
		expect(query.get("endDate")).toBe("2011-12-31");
		await route.fulfill({ json: Array.from({ length: 35 }, (_, i) => ({ totalPercentage: i, goalStatuses: [] })) });
	});
	await nav.open("/monthreport");
	await expect(page.getByRole("heading", { name: "December 2011" })).toBeVisible();
	const grid = page.getByRole("link", { name: /December (29|30|31), 2011/ });
	await expect(grid).toHaveCount(3);
	await expect(grid.nth(0)).toHaveAttribute("href", "/day/2011-12-29");
	await expect(grid.nth(1)).toHaveAttribute("href", "/day/2011-12-30");
	await expect(grid.nth(2)).toHaveAttribute("href", "/day/2011-12-31");
	await expect(grid.nth(1)).toContainText("33.00%");
	await expect(grid.nth(2)).toContainText("34.00%");
});

test("TZ-4: the Day Summary link advances across account midnight in an open tab", async ({ page, nav }) => {
	// Match the SSR calendar date, then advance just the browser past its account midnight.
	const today = accountNow();
	const midnight = today.plus({ days: 1 }).startOf("day");
	await page.clock.install({ time: midnight.minus({ minutes: 5 }).toJSDate() });
	await nav.open("/dashboard");

	const day = page.getByRole("link", { name: "Day Summary", exact: true });
	await expect(day).toHaveAttribute("href", `/day/${today.toISODate()}`);
	await page.clock.fastForward(6 * 60_000);
	await expect(day).toHaveAttribute("href", `/day/${midnight.toISODate()}`);
});

test("TZ-5: an undated goal override defaults to the day on the account's clock", async ({ page, nav }) => {
	await page.clock.setFixedTime(new Date("2026-01-16T02:00:00Z"));
	await nav.open("/goaloverride");

	await expect(page.getByRole("heading", { name: "Create Goal Override" })).toBeVisible();
	await expect(page.getByRole("button", { name: "Jan 15, 2026", exact: true })).toBeVisible();
});

test("TZ-5: fixing the heatmap's Today preset preserves the account's date", async ({ page, nav, api }) => {
	const original = await api.getWidgets();
	const end = { kind: "preset", preset: "today" };
	await api.setWidgets([{ widgetType: "hourly-heatmap", config: { type: "hourly-heatmap", dateRange: { start: end, end } } }]);
	try {
		await page.clock.setFixedTime(new Date("2026-01-16T02:00:00Z"));
		await nav.open("/dashboard");
		await page.getByRole("button", { name: "Customize" }).click();
		await page.getByRole("button", { name: "Hourly Heatmap settings" }).click();

		const dialog = page.getByRole("dialog", { name: "Hourly Heatmap settings" });
		const start = dialog.getByRole("combobox").first();
		await start.press("Space");
		const specificDate = page.getByText("Specific date", { exact: true });
		await expect(specificDate).toBeVisible();
		const saved = page.waitForResponse(
			(response) => response.url().endsWith("/api/dashboard/widgets") && response.request().method() === "POST",
			{ timeout: 5_000 },
		);
		await Promise.all([saved, specificDate.click()]);

		expect(await api.getWidgets()).toEqual([{
			widgetType: "hourly-heatmap",
			config: { type: "hourly-heatmap", dateRange: { start: { kind: "fixed", date: "2026-01-15" }, end } },
		}]);
	} finally {
		await api.setWidgets(original);
	}
});

async function simulateZoneChange(page: Page) {
	// Simulate the phone changing settings without changing the worker's shared history.
	await page.route("**/api/user/settings", async route => {
		const response = await route.fetch();
		await route.fulfill({ response, json: { ...await response.json(), TimezoneId: 9876 } });
	});
	await page.route("**/api/user/timezone", route => route.fulfill({ json: { TimezoneId: 9876, TimezoneName: "Europe/London" } }));
}

test("an open calendar reloads records after a same-day account zone change", async ({ page, nav }) => {
	await page.clock.setFixedTime(new Date("2026-01-15T17:00:00Z"));
	const initial = page.waitForResponse("**/api/record/days?*");
	await nav.open("/monthreport");
	await initial;
	await simulateZoneChange(page);
	const refreshed = page.waitForResponse("**/api/record/days?*");
	await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
	await refreshed;
});

test("USE2-1: a same-day zone change reloads the day and preserves historical times", async ({ page, nav, api }) => {
	const bucket = await api.createBucket();
	const startTime = Date.parse("2025-11-30T22:00:00-05:00") / 1000;
	await api.createEntry({ bucketId: bucket.Id, startTime, endTime: startTime + 3600, description: "Late NY work" });
	await page.clock.setFixedTime(new Date("2026-01-15T17:00:00Z"));
	await nav.open("/day/2025-11-30");
	await expect(page.getByText("Late NY work")).toBeVisible();

	await simulateZoneChange(page);
	const day = page.waitForResponse("**/api/composite/day?date=2025-11-30");
	const bounds = page.waitForResponse("**/api/user/day-bounds?date=2025-11-30");
	await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
	await Promise.all([day, bounds]);
	// In the list, and in the sentence the strip above it gives a screen reader.
	await expect(page.getByRole("link", { name: /Late NY work/ })).toContainText("10:00 PM to");
	await expect(page.getByText("Timeline of 1 entry, from 10:00 PM to 11:00 PM.")).toBeAttached();
});

test("USE2-3: split at the first 01:55 when it is already the second 01:10", async ({ page, nav, api }) => {
	const bucket = await api.createBucket();
	// The server bounds a live timer's age. Supply this historical timer on its next poll.
	await page.clock.install({ time: new Date("2026-11-01T06:09:30Z") });
	await nav.open("/dashboard");
	await page.route("**/api/flow/current", route => route.fulfill({ json: {
		Id: 123, TimeBucketId: bucket.Id, TimeBucketName: bucket.Name, TimeBucketCode: bucket.Code,
		StartTime: Date.parse("2026-11-01T05:50:00Z") / 1000, Duration: 1200, IsRunning: true, Tags: [],
	} }));
	await page.clock.fastForward(31_000);
	await page.getByRole("button", { name: "More timer actions" }).click();
	await page.getByRole("menuitem", { name: "Split timer…" }).click();
	const dialog = page.getByRole("dialog", { name: "Split timer" });
	await dialog.locator('[data-reka-time-field-segment="minute"]').click();
	await page.keyboard.type("55");
	await expect(dialog.getByRole("button", { name: "Second (UTC-05:00)" })).toHaveAttribute("aria-pressed", "true");
	await dialog.getByRole("button", { name: "First (UTC-04:00)" }).click();
	await page.route("**/api/flow/split", route => route.fulfill({ json: { Success: true } }));
	const split = page.waitForRequest("**/api/flow/split");
	await dialog.getByRole("button", { name: "Split", exact: true }).click();
	const seconds = (await split).postDataJSON().splitTimestamp;
	expect(new Date(seconds * 1000).toISOString()).toMatch(/^2026-11-01T05:55:/);
});

test("USE2-3: editing the second occurrence keeps its offset until explicitly changed", async ({ page, nav, api }) => {
	const bucket = await api.createBucket();
	const startTime = Date.parse("2025-11-02T01:15:00-05:00") / 1000;
	const id = await api.createEntry({ bucketId: bucket.Id, startTime, endTime: startTime + 3600 });
	await nav.open(`/entry/${id}`);
	await page.locator('[data-reka-time-field-segment="hour"]').first().click();
	await page.keyboard.type("01");
	await expect(page.getByRole("button", { name: "Second (UTC-05:00)" })).toHaveAttribute("aria-pressed", "true");
	await page.locator('[data-reka-time-field-segment="second"]').first().click();
	await page.keyboard.type("05");
	const saved = page.waitForResponse("**/api/entry/edit");
	await page.getByRole("button", { name: "Save", exact: true }).click();
	expect((await (await saved).json()).Success).toBe(true);
	expect((await (await page.request.get(`/api/entry/${id}`)).json()).StartTime).toBe(startTime + 5);
});

test("USE2-4: skipped wall time blocks Save until corrected", async ({ page, nav }) => {
	await nav.open("/entry?date=2025-03-09");
	const hour = page.locator('[data-reka-time-field-segment="hour"]').first();
	await hour.click();
	await page.keyboard.type("02");
	await expect(page.getByText(/This time does not exist in America/)).toBeVisible();
	const save = page.getByRole("button", { name: "Save", exact: true });
	await expect(save).toBeDisabled();
	await hour.click();
	await page.keyboard.type("03");
	await expect(save).toBeEnabled();
	await expect(page.locator('p[aria-live="polite"]')).toHaveText("Duration: 7 h");
});
