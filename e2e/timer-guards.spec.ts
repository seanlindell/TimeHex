/**
 * The header's timer controls on a timer that changed elsewhere (FE-2, FE-3).
 * Split and Adjust act only on the timer they were opened for, and say so when
 * the server refuses; Stop and Switch act on whatever is running. Each test
 * changes the timer through the API, as another device would, inside the
 * header's 30-second refresh window.
 */
import { expect, test } from "./support/fixtures";
import type { CurrentFlowView } from "../shared/types/view/CurrentFlowView";

test.describe("timer controls on a timer changed elsewhere", () => {
	// The toast's title is matched exactly: its live region repeats the text
	// with a "Notification" prefix, which a pattern would also match.
	test("FE-2: a split the server refuses is reported, not closed silently", async ({ page, nav, api }) => {
		const first = await api.createBucket();
		const second = await api.createBucket();
		const now = Math.floor(Date.now() / 1000);
		await api.startFlow({ bucketId: first.Id, startTime: now - 2 * 3600 });

		await nav.open("/dashboard");
		await page.getByRole("button", { name: "More timer actions" }).click();
		await page.getByRole("menuitem", { name: "Split timer…" }).click();
		const dialog = page.getByRole("dialog", { name: "Split timer" });
		await expect(dialog).toBeVisible();

		// Meanwhile, on the phone, the user switched to another bucket a minute ago.
		await api.startFlow({ bucketId: second.Id, startTime: now - 60 });

		// "15m ago" is before the new timer started, so the server refuses the split.
		await dialog.getByRole("button", { name: "15m ago" }).click();
		const answer = page.waitForResponse((response) => response.url().endsWith("/api/flow/split"));
		await dialog.getByRole("button", { name: "Split" }).click();
		expect(((await (await answer).json()) as { Success: boolean }).Success, "the server refused the split").toBe(false);

		await expect(page.getByText("Couldn't split timer", { exact: true }).or(dialog.getByRole("alert"))).toBeVisible();
		await api.discardFlow(second.Id);
	});

	test("FE-2: a stale split whose point fits the new timer too leaves the new timer alone", async ({ page, nav, api }) => {
		const first = await api.createBucket();
		const second = await api.createBucket();
		const now = Math.floor(Date.now() / 1000);
		await api.startFlow({ bucketId: first.Id, startTime: now - 2 * 3600 });

		await nav.open("/dashboard");
		await page.getByRole("button", { name: "More timer actions" }).click();
		await page.getByRole("menuitem", { name: "Split timer…" }).click();
		const dialog = page.getByRole("dialog", { name: "Split timer" });
		await expect(dialog).toBeVisible();

		// Switched elsewhere half an hour ago: "15m ago" is inside this timer too,
		// so only the start the dialog sends tells the server it is the wrong one.
		await api.startFlow({ bucketId: second.Id, startTime: now - 1800 });

		await dialog.getByRole("button", { name: "15m ago" }).click();
		const answer = page.waitForResponse((response) => response.url().endsWith("/api/flow/split"));
		await dialog.getByRole("button", { name: "Split" }).click();
		expect(((await (await answer).json()) as { Success: boolean }).Success, "the server refused the split").toBe(false);

		const current = (await (await page.request.get("/api/flow/current")).json()) as CurrentFlowView;
		expect(current.TimeBucketId).toBe(second.Id);
		expect(current.StartTime, "the new timer was not split").toBe(now - 1800);
		await expect(page.getByText("Couldn't split timer", { exact: true })).toBeVisible();
		// Its choices were for the old timer, so the dialog goes with it.
		await expect(dialog).toBeHidden();
		await api.discardFlow(second.Id);
	});

	test("FE-2: a split refused for the timer shown keeps the dialog and its input", async ({ page, nav, api, request }) => {
		const first = await api.createBucket();
		const target = await api.createBucket();
		const now = Math.floor(Date.now() / 1000);
		await api.startFlow({ bucketId: first.Id, startTime: now - 2 * 3600 });

		await nav.open("/dashboard");
		await page.getByRole("button", { name: "More timer actions" }).click();
		await page.getByRole("menuitem", { name: "Split timer…" }).click();
		const dialog = page.getByRole("dialog", { name: "Split timer" });
		await expect(dialog).toBeVisible();
		await dialog.getByRole("combobox").click();
		await page.getByRole("option", { name: target.Name }).click();
		await dialog.getByPlaceholder("What are you working on now?").fill("Keep this draft");
		await dialog.getByRole("button", { name: "15m ago" }).click();

		// The bucket to keep tracking in is archived on another device meanwhile.
		const archived = await request.post("/api/bucket/delete", { data: { id: target.Id } });
		expect(((await archived.json()) as { Success: boolean }).Success).toBe(true);

		const answer = page.waitForResponse((response) => response.url().endsWith("/api/flow/split"));
		await dialog.getByRole("button", { name: "Split" }).click();
		expect(((await (await answer).json()) as { Success: boolean }).Success, "the server refused the split").toBe(false);

		await expect(page.getByText("Couldn't split timer", { exact: true })).toBeVisible();
		await expect(dialog).toBeVisible();
		await expect(dialog.getByPlaceholder("What are you working on now?")).toHaveValue("Keep this draft");
		await page.keyboard.press("Escape");
		await api.discardFlow(first.Id);
	});

	// Stop and Switch act on whatever is running when they arrive: a timer that
	// changed elsewhere is ended now, as stopping or switching it on screen would.
	test("Stop in a tab showing an older timer stops the timer running now", async ({ page, nav, api, request }) => {
		const first = await api.createBucket();
		const second = await api.createBucket();
		const now = Math.floor(Date.now() / 1000);
		await api.startFlow({ bucketId: first.Id, startTime: now - 2 * 3600 });

		await nav.open("/dashboard");
		await expect(page.getByText(first.Code, { exact: true })).toBeVisible();

		// Within the header's 30-second refresh, a switch happens on another device.
		await api.startFlow({ bucketId: second.Id, startTime: now - 120 });

		const answer = page.waitForResponse((response) => response.url().endsWith("/api/flow/stop"));
		await page.getByRole("button", { name: "Stop timer" }).click();
		expect(((await (await answer).json()) as { Success: boolean }).Success, "the stop went through").toBe(true);

		const current = (await (await request.get("/api/flow/current")).json()) as CurrentFlowView;
		expect(current.IsRunning, "nothing is running").toBe(false);
		const today = (await (await request.get("/api/entry/today")).json()) as { TimeBucketId: number; StartTime: number }[];
		expect(today.some((entry) => entry.TimeBucketId === second.Id && entry.StartTime === now - 120), "the timer started elsewhere was saved as an entry").toBe(true);
		await expect(page.getByText("Nothing running")).toBeVisible();
	});

	test("Switch in a tab showing an older timer ends the timer running now and starts the new one", async ({ page, nav, api, request }) => {
		const first = await api.createBucket();
		const second = await api.createBucket();
		const third = await api.createBucket();
		const now = Math.floor(Date.now() / 1000);
		await api.startFlow({ bucketId: first.Id, startTime: now - 2 * 3600 });

		await nav.open("/dashboard");
		await expect(page.getByText(first.Code, { exact: true })).toBeVisible();
		await page.getByRole("button", { name: "Switch bucket" }).click();
		const dialog = page.getByRole("dialog", { name: "Switch bucket" });
		await expect(dialog).toBeVisible();

		await api.startFlow({ bucketId: second.Id, startTime: now - 60 });

		const answer = page.waitForResponse((response) => response.url().endsWith("/api/flow/new"));
		await page.getByPlaceholder("Search Buckets").fill(third.Code);
		await page.keyboard.press("Enter");
		expect(((await (await answer).json()) as { Success: boolean }).Success, "the switch went through").toBe(true);

		const current = (await (await request.get("/api/flow/current")).json()) as CurrentFlowView;
		expect(current.TimeBucketId).toBe(third.Id);
		const today = (await (await request.get("/api/entry/today")).json()) as { TimeBucketId: number; StartTime: number }[];
		expect(today.some((entry) => entry.TimeBucketId === second.Id && entry.StartTime === now - 60), "the timer started elsewhere was saved as an entry").toBe(true);
		await expect(dialog).toBeHidden();
		await expect(page.getByText(third.Code, { exact: true })).toBeVisible();
		await api.discardFlow(third.Id);
	});

	test("FE-3: Adjust saved for a timer that has since switched leaves the new timer alone", async ({ page, nav, api }) => {
		const first = await api.createBucket();
		const second = await api.createBucket();
		const now = Math.floor(Date.now() / 1000);
		await api.startFlow({ bucketId: first.Id, startTime: now - 2 * 3600, description: "First" });

		await nav.open("/dashboard");
		await page.getByRole("button", { name: "More timer actions" }).click();
		await page.getByRole("menuitem", { name: "Adjust timer…" }).click();
		const dialog = page.getByRole("dialog", { name: "Adjust timer" });
		await expect(dialog).toBeVisible();

		await api.startFlow({ bucketId: second.Id, startTime: now - 60, description: "Second" });

		await dialog.getByLabel("Description").fill("Meant for the first timer");
		const answer = page.waitForResponse((response) => response.url().endsWith("/api/flow/replace"));
		await dialog.getByRole("button", { name: "Save" }).click();
		expect(((await (await answer).json()) as { Success: boolean }).Success, "the server refused the adjustment").toBe(false);

		const current = (await (await page.request.get("/api/flow/current")).json()) as CurrentFlowView;
		expect(current.TimeBucketId).toBe(second.Id);
		expect(current.Description).toBe("Second");
		await expect(page.getByText("Couldn't update timer", { exact: true })).toBeVisible();
		await api.discardFlow(second.Id);
	});

	test("the dashboard timer widget drops a tag deleted elsewhere and its retry starts the timer", async ({ page, nav, api, request }) => {
		const bucket = await api.createBucket();
		const tag = await api.createTag();
		// The header and the widget are two instances of the same card, each
		// with its own dialogs.
		const widgets = await api.getWidgets();
		let sendRetry = () => {};
		await api.setWidgets([...widgets, { widgetType: "current-flow", config: null }]);
		try {
			await nav.open("/dashboard");
			await page.locator("main").getByRole("button", { name: "Start", exact: true }).click();
			const dialog = page.getByRole("dialog", { name: "Start tracking" });
			await expect(dialog).toBeVisible();
			await dialog.getByPlaceholder("Description").fill("Kept through the retry");
			await dialog.getByRole("combobox").click();
			await page.getByRole("option", { name: tag.Name }).click();
			// A multiple select stays open after a pick; Escape closes the list,
			// not the dialog (as in catalog.spec.ts).
			await page.keyboard.press("Escape");
			await expect(page.getByRole("listbox")).toBeHidden();
			await expect(dialog).toBeVisible();

			// Today's entries stay on their way until the retry is sent: a refusal
			// refreshes the page behind the dialog, which must not hold the dialog.
			const retrySent = new Promise<void>((resolve) => { sendRetry = resolve; });
			await page.route("**/api/entry/today", async (route) => {
				await retrySent;
				await route.continue();
			});

			// Deleted on another device before the user picks the bucket.
			const deleted = await request.post("/api/tag/delete", { data: { id: tag.Id } });
			expect(((await deleted.json()) as { Success: boolean }).Success).toBe(true);

			const refused = page.waitForResponse((response) => response.url().endsWith("/api/flow/new"));
			await dialog.getByPlaceholder("Search Buckets").fill(bucket.Code);
			await page.keyboard.press("Enter");
			expect(((await (await refused).json()) as { Success: boolean }).Success, "the deleted tag is refused").toBe(false);
			await expect(page.getByText("Tags changed", { exact: true })).toBeVisible();

			const retried = page.waitForResponse((response) => response.url().endsWith("/api/flow/new"));
			await dialog.getByPlaceholder("Search Buckets").fill(bucket.Code);
			await page.keyboard.press("Enter");
			const retry = await retried;
			sendRetry();
			expect(retry.request().postDataJSON()).toMatchObject({ newTags: [], description: "Kept through the retry" });
			expect(((await retry.json()) as { Success: boolean }).Success, "the retry starts the timer").toBe(true);
		} finally {
			sendRetry();
			await api.setWidgets(widgets);
			const current = (await (await request.get("/api/flow/current")).json()) as CurrentFlowView;
			if (current.IsRunning) await api.discardFlow(bucket.Id);
		}
	});
});
