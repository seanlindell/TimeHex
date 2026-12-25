import { uniqueSuffix } from "./support/data";
import { expect, test } from "./support/fixtures";

test.describe("the timer", () => {
	test("starts from the keyboard, is adjusted, and stops into today's entries @mobile", async ({ page, nav, api }) => {
		const bucket = await api.createBucket();
		const description = `Timer ${uniqueSuffix()}`;

		await nav.open("/dashboard");
		await expect(page.getByText("Nothing running")).toBeVisible();

		// Hold the ranking response: no clickable buckets may appear in the
		// temporary repository order while the fresh ranking is loading, but
		// the search box is there at once, so typing lands in it.
		let releaseRanking!: () => void;
		const rankingReady = new Promise<void>((resolve) => { releaseRanking = resolve; });
		await page.route("**/api/goal/whatnext", async (route) => {
			await rankingReady;
			await route.continue();
		});

		// Keyboard only from here to a running timer: activate Start, type the
		// bucket's code into the autofocused search box, and press Enter, which
		// picks the bucket when it is the only match.
		await page.getByRole("button", { name: "Start" }).focus();
		await page.keyboard.press("Enter");
		await expect(page.getByRole("dialog", { name: "Start tracking" })).toBeVisible();
		await expect(page.getByRole("status").filter({ hasText: "Loading bucket suggestions" })).toBeVisible();
		// The dialog is drawn a moment before focus moves off the Start button, and
		// keys sent in between are lost: too short for a person, not for a test.
		await expect(page.getByPlaceholder("Search Buckets")).toBeFocused();
		await page.keyboard.type(bucket.Code);
		releaseRanking();
		await expect(page.getByRole("dialog").getByRole("button").filter({ hasText: bucket.Name })).toBeVisible();
		// What was typed while loading went to the search, not the description.
		await expect(page.getByPlaceholder("Search Buckets")).toHaveValue(bucket.Code);
		await expect(page.getByPlaceholder("Description")).toHaveValue("");
		await expect(page.getByPlaceholder("Search Buckets")).toBeFocused();
		await page.keyboard.press("Enter");

		const stop = page.getByRole("button", { name: "Stop timer" });
		await expect(stop).toBeVisible();
		// Taken after the timer is confirmed running, so this second is no earlier
		// than the flow's start second.
		const runningSince = Math.floor(Date.now() / 1000);
		await expect(page.getByText(bucket.Code, { exact: true })).toBeVisible();
		await expect(page.getByText(bucket.Name)).toBeVisible();

		// Adjust the running timer's description without stopping it.
		await page.getByRole("button", { name: "More timer actions" }).click();
		await page.getByRole("menuitem", { name: "Adjust timer…" }).click();
		const adjust = page.getByRole("dialog", { name: "Adjust timer" });
		await adjust.getByPlaceholder("What are you working on?").fill(description);
		await adjust.getByRole("button", { name: "Save" }).click();
		await expect(adjust).toBeHidden();
		await expect(page.getByText(description)).toBeVisible();
		await expect(stop).toBeVisible();

		// A flow stopped in the same second it started is not banked as an entry
		// (`FlowService.bankFlowAsEntry`), so let the clock move first.
		await expect.poll(() => Math.floor(Date.now() / 1000)).toBeGreaterThan(runningSince);
		await stop.click();
		await expect(page.getByText("Nothing running")).toBeVisible();

		// The stopped timer is now an entry, which the entry query lists (the
		// day summary would hide one this short behind its minimum-duration filter).
		await nav.to("Entry Query");
		await page.getByRole("button", { name: "Query" }).click();
		await expect(page.getByText("Query Results")).toBeVisible();
		await page.getByRole("heading", { name: "All Entries in Query" }).click();
		await expect(page.getByText(description)).toBeVisible();
	});

	test("USE-14: archived bucket running timer shows its name in Adjust timer and warns before permanent delete", async ({ page, nav, api }) => {
		const bucket = await api.createBucket({ name: `ArchivedTimer ${uniqueSuffix()}` });
		const startRes = await page.request.post("/api/flow/new", { data: { timeBucketId: bucket.Id } });
		expect((await startRes.json()).Success).toBe(true);
		const softDelRes = await page.request.post("/api/bucket/delete", { data: { id: bucket.Id } });
		expect((await softDelRes.json()).Success).toBe(true);

		await nav.open("/buckets");
		await expect(page.getByRole("button", { name: "Stop timer" })).toBeVisible();

		// Adjust timer displays "<Name> (deleted)" instead of the raw numeric bucket ID.
		await page.getByRole("button", { name: "More timer actions" }).click();
		await page.getByRole("menuitem", { name: "Adjust timer…" }).click();
		const adjust = page.getByRole("dialog", { name: "Adjust timer" });
		await expect(adjust.getByRole("combobox", { name: "Bucket" })).toHaveText(`${bucket.Name} (deleted)`);
		await adjust.getByRole("button", { name: "Cancel" }).click();
		await expect(adjust).toBeHidden();

		// Permanent delete warns explicitly about the running timer before confirming.
		await page.getByRole("button", { name: "Deleted Buckets" }).click();
		const card = page.getByText(bucket.Name, { exact: true }).locator("..");
		const permDeleteButton = card.getByRole("button", { name: "Permanently delete bucket" });
		await expect(permDeleteButton).toBeEnabled();
		// The section slides open, and a click aimed while it moves misses.
		await expect.poll(() => permDeleteButton.evaluate((button) => {
			const section = button.parentElement?.closest("[data-state]");
			return section?.getAttribute("data-state") === "open" && section.getAnimations().every((animation) => animation.playState === "finished");
		})).toBe(true);
		await permDeleteButton.click();

		const confirm = page.getByRole("dialog", { name: "Permanently Delete Bucket" });
		await expect(confirm).toContainText("A timer is currently running on this bucket and will be permanently deleted without saving an entry.");
		await confirm.getByRole("button", { name: "Yes" }).click();
		await expect(confirm).toBeHidden();
		await expect(page.getByText("Nothing running")).toBeVisible();
	});
});
