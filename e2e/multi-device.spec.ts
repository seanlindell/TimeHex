/**
 * The web app open on one device while the account changes on another (#292):
 * the phone, the iOS app, another tab. Each "other device" change goes through
 * the API with the worker's key, as the iOS app's would.
 */
import { expect, test } from "./support/fixtures";
import type { EditEntryView } from "../shared/types/view/EditEntryView";
import type { IActionResult } from "../shared/types/view/interfaces/IActionResult";

test.describe("multi-device consistency", () => {
	test("USE2-6: a description-only save keeps the bucket and tags another device changed", async ({ page, nav, api }) => {
		const work = await api.createBucket();
		const meetings = await api.createBucket();
		const focus = await api.createTag();
		const mobile = await api.createTag();
		const start = Math.floor(Date.now() / 1000) - 7200;
		const entryId = await api.createEntry({ bucketId: work.Id, startTime: start, endTime: start + 3600, description: "Original", tagIds: [focus.Id] });

		await nav.open("/entryquery");
		await nav.open(`/entry/${entryId}`);
		await expect(page.getByRole("heading", { name: "Edit Entry" })).toBeVisible();

		// Meanwhile the phone moves it to Meetings with the Mobile tag.
		await api.editEntry({ id: entryId, timeBucketId: meetings.Id, newTags: [mobile.Id] });

		await page.getByLabel("Description").fill("Desktop note");
		const saved = page.waitForResponse((response) => response.url().endsWith("/api/entry/edit"));
		await page.getByRole("button", { name: "Save" }).click();
		expect(((await (await saved).json()) as IActionResult<null>).Success).toBe(true);

		const stored = (await (await page.request.get(`/api/entry/${entryId}`)).json()) as EditEntryView;
		expect(stored.Description).toBe("Desktop note");
		expect(stored.TimeBucketId).toBe(meetings.Id);
		expect(stored.TagIds).toEqual([mobile.Id]);
	});

	test("USE2-6: a save of a field another device changed meanwhile is refused with a reason", async ({ page, nav, api }) => {
		const bucket = await api.createBucket();
		const start = Math.floor(Date.now() / 1000) - 7200;
		const entryId = await api.createEntry({ bucketId: bucket.Id, startTime: start, endTime: start + 3600, description: "Original" });

		await nav.open("/entryquery");
		await nav.open(`/entry/${entryId}`);
		await expect(page.getByRole("heading", { name: "Edit Entry" })).toBeVisible();

		await api.editEntry({ id: entryId, description: "Phone edit" });

		await page.getByLabel("Description").fill("Desktop note");
		await page.getByRole("button", { name: "Save" }).click();
		await expect(page.getByText(/changed on another device/).first()).toBeVisible();

		const stored = (await (await page.request.get(`/api/entry/${entryId}`)).json()) as EditEntryView;
		expect(stored.Description).toBe("Phone edit");
	});

	test("USE2-10: renaming a bucket another device archived meanwhile is refused", async ({ page, nav, api }) => {
		const bucket = await api.createBucket();

		await nav.open("/buckets");
		await page.getByRole("link", { name: new RegExp(`Edit bucket ${bucket.Code}`) }).click();
		await page.waitForURL(`**/bucket/${bucket.Id}`);
		await expect(page.getByLabel("Name")).toHaveValue(bucket.Name);

		await api.deleteBucket(bucket.Id);

		await page.getByLabel("Name").fill(`${bucket.Name} renamed`);
		const saved = page.waitForResponse((response) => response.url().endsWith("/api/bucket/edit"));
		await page.getByRole("button", { name: "Save" }).click();
		expect(((await (await saved).json()) as IActionResult<null>).Success).toBe(false);
		await expect(page.getByText(/was deleted/).first()).toBeVisible();
	});

	test("#318: a goal on a bucket another device archived meanwhile is refused", async ({ page, nav, api }) => {
		const bucket = await api.createBucket();

		await nav.open("/goal");
		await page.getByLabel("Goal Name").fill("Late goal");
		await page.getByLabel("Code").fill("LATE");
		await page.getByRole("combobox", { name: "Goal Buckets" }).click();
		await page.getByRole("option", { name: bucket.Name }).click();
		await page.keyboard.press("Escape");

		await api.deleteBucket(bucket.Id);

		const saved = page.waitForResponse((response) => response.url().endsWith("/api/goal/create"));
		await page.getByRole("button", { name: "Save" }).click();
		expect(((await (await saved).json()) as IActionResult<null>).Success).toBe(false);
		await expect(page.getByText(/was deleted/).first()).toBeVisible();
	});

	test("#318: a goal keeps the deleted bucket it has, and offers no other", async ({ page, nav, api }) => {
		const linked = await api.createBucket();
		const other = await api.createBucket();
		const goal = await api.createGoal({ bucketIds: [linked.Id], minimumSeconds: 3600 });
		await api.deleteBucket(linked.Id);
		await api.deleteBucket(other.Id);

		await nav.open("/goals");
		await nav.open(`/goal/${goal.Id}`);
		await expect(page.getByRole("checkbox", { name: "Include Deleted Buckets" })).toBeChecked();
		await page.getByRole("combobox", { name: "Goal Buckets" }).click();
		await expect(page.getByRole("option", { name: linked.Name })).toBeVisible();
		await expect(page.getByRole("option", { name: other.Name })).toHaveCount(0);
		await page.keyboard.press("Escape");

		await page.getByLabel("Goal Name").fill("Renamed goal");
		const saved = page.waitForResponse((response) => response.url().endsWith("/api/goal/edit"));
		await page.getByRole("button", { name: "Save" }).click();
		expect(((await (await saved).json()) as IActionResult<null>).Success).toBe(true);
	});

	test("USE2-7 / DASH-3: a timer stopped on another device shows up in today's widgets", async ({ page, nav, api }) => {
		const widgets = await api.getWidgets();
		const bucket = await api.createBucket();
		const description = `Morning sprint ${Date.now()}`;
		try {
			await api.setWidgets([{ widgetType: "time-activity-today", config: null }]);
			await api.startFlow({ bucketId: bucket.Id, startTime: Math.floor(Date.now() / 1000) - 600, description });

			await page.clock.install({ time: new Date() });
			await nav.open("/dashboard");
			await expect(page.locator("header")).toContainText(description);
			await expect(page.locator("main").getByText(description)).toHaveCount(0);

			// The phone stops it, banking ten minutes.
			await api.stopFlow();

			// The header's 30-second poll sees it; the widgets follow.
			await page.clock.fastForward("00:31");
			await expect(page.locator("header")).toContainText("Nothing running");
			await expect(page.locator("main").getByText(description).first()).toBeVisible();
		} finally {
			await api.setWidgets(widgets);
		}
	});

	test("USE2-8: a dashboard left open across a month's end moves on to the new month", async ({ page, nav, api }) => {
		const widgets = await api.getWidgets();
		try {
			await api.setWidgets([{ widgetType: "hourly-heatmap", config: null }]);

			await page.clock.install({ time: new Date("2026-11-30T23:55:00-05:00") });
			await nav.open("/dashboard");
			await expect(page.getByText("Nov 1 – Nov 30, 2026")).toBeVisible();

			// The laptop sleeps overnight and wakes in December.
			await page.clock.setFixedTime(new Date("2026-12-01T08:30:00-05:00"));
			await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));

			await expect(page.getByText("Dec 1 – Dec 31, 2026")).toBeVisible();
		} finally {
			await api.setWidgets(widgets);
		}
	});

	test("USE2-9: a tag made on another device and put on the timer shows in the header", async ({ page, nav, api }) => {
		const bucket = await api.createBucket();
		await page.clock.install({ time: new Date() });
		await nav.open("/dashboard");

		const tag = await api.createTag();
		// Started on the phone, carrying the tag the phone just made.
		await api.startFlow({ bucketId: bucket.Id, startTime: Math.floor(Date.now() / 1000) - 180, description: "From the phone", tagIds: [tag.Id] });
		try {
			await page.clock.fastForward("00:31");
			await expect(page.locator("header")).toContainText(bucket.Code);
			await expect(page.locator("header").getByRole("button", { name: new RegExp(`Edit tags ${tag.Code}`) })).toBeVisible();
		} finally {
			await api.discardFlow(bucket.Id);
		}
	});

	test("USE2-13: customizing keeps a widget another device added after the dashboard opened", async ({ page, nav, api }) => {
		const widgets = await api.getWidgets();
		try {
			await api.setWidgets([{ widgetType: "time-activity-today", config: null }]);
			await nav.open("/dashboard");

			// The phone adds Bucket Totals.
			await api.setWidgets([{ widgetType: "time-activity-today", config: null }, { widgetType: "bucket-totals", config: null }]);

			await page.getByRole("button", { name: "Customize" }).click();
			await page.getByRole("button", { name: "Add widget" }).click();
			const saved = page.waitForResponse((response) => response.url().endsWith("/api/dashboard/widgets") && response.request().method() === "POST");
			await page.getByRole("button", { name: /Hourly Heatmap/i }).click();
			await saved;

			const stored = (await api.getWidgets()).map((widget) => widget.widgetType);
			expect(stored).toEqual(["time-activity-today", "bucket-totals", "hourly-heatmap"]);
		} finally {
			await api.setWidgets(widgets);
		}
	});
});

