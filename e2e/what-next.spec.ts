import type { WhatNextView } from "../shared/types/view/WhatNextView";
import { expect, test } from "./support/fixtures";

test("adds the What next widget and shows ranked bucket estimates @mobile", async ({ page, nav, api }) => {
	// More than five buckets makes the top-five boundary explicit.
	for (let i = 0; i < 6; i++) await api.createBucket();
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
	for (const bucket of suggestions.Suggestions.slice(0, 5)) {
		await expect(page.getByText(bucket.Name, { exact: false })).toBeVisible();
	}
	// Midnight can leave a positive estimate shorter than half a minute.
	// Exercise the real API shape with only its window clipped for display.
	await page.route("**/api/goal/whatnext", async (route) => {
		const response = await route.fetch();
		const estimate = await response.json() as WhatNextView;
		await route.fulfill({ response, json: { ...estimate, WindowSeconds: 20, EndsAtMidnight: true } });
	});
	await page.getByRole("button", { name: "Refresh suggestions" }).click();
	await expect(page.getByText("Next 20 seconds · percentage points")).toBeVisible();
	await page.getByRole("button", { name: /^(Start|Switch bucket)$/ }).first().click();
	await expect(page.getByRole("dialog").getByRole("button").filter({ hasText: "percentage points in 20 seconds" }).first()).toBeVisible();
	await page.keyboard.press("Escape");
});
