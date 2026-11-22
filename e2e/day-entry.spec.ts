import { accountNow, accountTime, uniqueSuffix } from "./support/data";
import { expect, test } from "./support/fixtures";

test.describe("adding an entry from a day", () => {
	test("opens on that day after its last entry and comes back to the day @mobile", async ({ page, nav, api }) => {
		// Four days back: no other spec writes there, so this day's last entry
		// is the one created here, whatever ran earlier in the worker.
		const daysAgo = 4;
		const date = accountNow().minus({ days: daysAgo }).toISODate()!;
		const bucket = await api.createBucket();
		const earlier = `Earlier ${uniqueSuffix()}`;
		const added = `Forgotten ${uniqueSuffix()}`;
		await api.createEntry({ bucketId: bucket.Id, startTime: accountTime(daysAgo, 9, 0), endTime: accountTime(daysAgo, 10, 30), description: earlier });

		await nav.open(`/day/${date}`);
		await expect(page.getByText(earlier)).toBeVisible();
		await page.getByRole("link", { name: "Add entry" }).click();

		// The form follows the day's last entry for an hour: 10:30 to 11:30.
		await expect(page.getByRole("heading", { name: "Create Entry" })).toBeVisible();
		await expect(page.getByText("Duration: 1 h", { exact: true })).toBeVisible();
		await page.getByRole("combobox", { name: "Bucket" }).click();
		await page.getByRole("option", { name: bucket.Name }).click();
		await page.getByLabel("Description").fill(added);
		await page.getByRole("button", { name: "Save" }).click();

		// Back on the same day, which lists the new entry beside the old one.
		await page.waitForURL(`**/day/${date}`);
		const entry = page.getByRole("link").filter({ hasText: added });
		await expect(entry).toBeVisible();
		await expect(entry).toContainText("10:30 AM");
		await expect(entry).toContainText("11:30 AM");
		await expect(page.getByText(earlier)).toBeVisible();
	});

	test("stops where a running timer started", async ({ page, nav, api }) => {
		// Six days back, a day no other spec writes to.
		const daysAgo = 6;
		const date = accountNow().minus({ days: daysAgo }).toISODate()!;
		const bucket = await api.createBucket();
		const earlier = `Before timer ${uniqueSuffix()}`;
		await api.createEntry({ bucketId: bucket.Id, startTime: accountTime(daysAgo, 9, 0), endTime: accountTime(daysAgo, 10, 30), description: earlier });
		await api.startFlow({ bucketId: bucket.Id, startTime: accountTime(daysAgo, 11, 0) });
		try {
			await nav.open(`/day/${date}`);
			await expect(page.getByText(earlier)).toBeVisible();
			await page.getByRole("link", { name: "Add entry" }).click();

			// 10:30, where the last entry ended, to 11:00, where the timer took over.
			await expect(page.getByRole("heading", { name: "Create Entry" })).toBeVisible();
			await expect(page.getByText("Duration: 30 min", { exact: true })).toBeVisible();
		} finally {
			await api.discardFlow(bucket.Id);
		}
	});

	test("Cancel waits while a save is out, which then returns to the day once", async ({ page, nav, api }) => {
		const date = accountNow().minus({ days: 7 }).toISODate()!;
		const bucket = await api.createBucket();
		const added = `Slow save ${uniqueSuffix()}`;
		let release!: () => void;
		const held = new Promise<void>((resolve) => {
			release = resolve;
		});
		await page.route("**/api/entry/create", async (route) => {
			await held;
			await route.continue();
		});
		try {
			await nav.open(`/day/${date}`);
			await page.getByRole("link", { name: "Add entry" }).click();
			await expect(page.getByRole("heading", { name: "Create Entry" })).toBeVisible();
			await page.getByRole("combobox", { name: "Bucket" }).click();
			await page.getByRole("option", { name: bucket.Name }).click();
			await page.getByLabel("Description").fill(added);
			await page.getByRole("button", { name: "Save" }).click();

			await expect(page.getByRole("button", { name: "Cancel" })).toBeDisabled();
			release();
			await page.waitForURL(`**/day/${date}`);
			await expect(page.getByRole("link").filter({ hasText: added })).toBeVisible();
		} finally {
			release();
			await page.unroute("**/api/entry/create");
		}
	});

	test("Cancel leaves the form without saving", async ({ page, nav }) => {
		const date = accountNow().minus({ days: 5 }).toISODate()!;

		await nav.open(`/day/${date}`);
		await page.getByRole("link", { name: "Add entry" }).click();
		await expect(page.getByRole("heading", { name: "Create Entry" })).toBeVisible();
		// A day with nothing on it starts at 9:00 for an hour.
		await expect(page.getByText("Duration: 1 h", { exact: true })).toBeVisible();

		await page.getByRole("button", { name: "Cancel" }).click();
		await page.waitForURL(`**/day/${date}`);
		await expect(page.getByRole("link", { name: "Add entry" })).toBeVisible();
	});
});
