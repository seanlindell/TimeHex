import { expect, test } from "./support/fixtures";

test.describe("landing and pricing pages, signed out", () => {
	// The public pages are for people without an account, so these run without a session.
	test.use({ storageState: { cookies: [], origins: [] } });

	test("the landing page links to signup, login and pricing @mobile", async ({ page, nav }) => {
		await nav.open("/");

		await expect(page.getByRole("heading", { level: 1, name: "TimeHex" })).toBeVisible();
		await expect(page.getByRole("link", { name: "Sign Up" })).toBeVisible();
		await expect(page.getByRole("link", { name: "Login" })).toBeVisible();

		await page.getByRole("link", { name: "See pricing" }).first().click();
		await page.waitForURL("**/pricing");
		await expect(page.getByRole("heading", { level: 1, name: "Pricing" })).toBeVisible();
	});

	test("the pricing page shows the hosted plan and the self-hosted option", async ({ page, nav }) => {
		await nav.open("/pricing");

		await expect(page.getByRole("heading", { name: "Hosted", exact: true })).toBeVisible();
		await expect(page.getByText("$25/year")).toBeVisible();
		await expect(page.getByText("30-day money-back guarantee")).toBeVisible();
		await expect(page.getByRole("heading", { name: "Self-hosted" })).toBeVisible();

		// The footer's legal links are the ones the merchant-of-record review checks for.
		for (const name of ["Terms", "Privacy", "Refund policy", "Contact"]) {
			await expect(page.getByRole("link", { name, exact: true })).toBeVisible();
		}
	});
});

test.describe("landing page, signed in", () => {
	test("a signed-in user is sent from the landing page to the dashboard", async ({ page }) => {
		await page.goto("/");
		await page.waitForURL("**/dashboard");
	});
});
