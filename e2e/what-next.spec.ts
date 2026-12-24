import type { WhatNextView } from "../shared/types/view/WhatNextView";
import { expect, test } from "./support/fixtures";

test("adds the What next widget and shows ranked bucket estimates @mobile", async ({ page, nav, api }) => {
	// More than five buckets makes the top-five boundary explicit.
	for (let i = 0; i < 6; i++) await api.createBucket();
	// The real API answer, with only its window replaced: the server cuts the
	// window short at midnight, so the real one depends on the time of day.
	let shown: Pick<WhatNextView, "WindowSeconds" | "EndsAtMidnight"> = { WindowSeconds: 1800, EndsAtMidnight: false };
	await page.route("**/api/goal/whatnext", async (route) => {
		const response = await route.fetch();
		const estimate = await response.json() as WhatNextView;
		await route.fulfill({ response, json: { ...estimate, ...shown } });
	});
	await nav.open("/dashboard");
	await page.getByRole("button", { name: "Customize", exact: true }).click();
	await page.getByRole("button", { name: "Add widget", exact: true }).click();
	const suggestionsResponse = page.waitForResponse((response) => response.url().includes("/api/goal/whatnext") && response.ok());
	await page.getByRole("dialog").getByRole("button", { name: "What next" }).click();
	const suggestions = await (await suggestionsResponse).json() as WhatNextView;
	await page.getByRole("button", { name: "Done", exact: true }).click();
	await expect(page.getByRole("heading", { name: "What next", exact: true })).toBeVisible();
	await expect(page.getByRole("button", { name: "Refresh suggestions" })).toBeVisible();
	await expect(page.getByText("Next 30 minutes · percentage points")).toBeVisible();
	// Scoped to the widget: other widgets can show the same buckets.
	const suggested = page.getByRole("list", { name: "Suggested buckets" });
	for (const bucket of suggestions.Suggestions.slice(0, 5)) {
		await expect(suggested.getByText(bucket.Name, { exact: false })).toBeVisible();
	}
	// Midnight can leave a positive estimate shorter than half a minute.
	shown = { WindowSeconds: 20, EndsAtMidnight: true };
	await page.getByRole("button", { name: "Refresh suggestions" }).click();
	await expect(page.getByText("Next 20 seconds · percentage points")).toBeVisible();
	await page.getByRole("button", { name: /^(Start|Switch bucket)$/ }).first().click();
	await expect(page.getByRole("dialog").getByRole("button").filter({ hasText: "percentage points in 20 seconds" }).first()).toBeVisible();
	await page.keyboard.press("Escape");
});

test("shows the plain bucket list when the ranking is slow @mobile", async ({ page, nav, api }) => {
	const bucket = await api.createBucket();
	let release!: () => void;
	const held = new Promise<void>((resolve) => { release = resolve; });
	await page.route("**/api/goal/whatnext", async (route) => {
		await held;
		await route.abort().catch(() => {});
	});
	await nav.open("/dashboard");
	await page.getByRole("button", { name: /^(Start|Switch bucket)$/ }).first().click();
	const dialog = page.getByRole("dialog", { name: /^(Start tracking|Switch bucket)$/ });
	await expect(dialog.getByRole("status").filter({ hasText: "Loading bucket suggestions" })).toBeVisible();
	// The dialog gives up on the ranking after two seconds.
	await expect(dialog.getByRole("button").filter({ hasText: bucket.Name })).toBeVisible({ timeout: 5000 });
	await expect(dialog.getByText("percentage points")).toHaveCount(0);
	release();
	await page.keyboard.press("Escape");
});
