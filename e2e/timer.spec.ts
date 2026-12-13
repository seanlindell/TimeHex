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
});
