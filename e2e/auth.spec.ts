import { expect, test } from "./support/fixtures";
import { uniqueSuffix } from "./support/data";

// These tests are about getting a session, so they start without one.
test.use({ storageState: { cookies: [], origins: [] } });

test.describe("email signup, login and logout", () => {
	test("a new user signs up, logs out, and logs back in @mobile", async ({ page, nav }) => {
		const suffix = uniqueSuffix();
		const email = `signup-${suffix}@e2e.test`;
		const password = `signup-password-${suffix}`;

		await nav.open("/signup");
		await expect(page.getByText("Sign Up", { exact: true }).first()).toBeVisible();

		await page.getByPlaceholder("Name").fill(`Signup ${suffix}`);
		await page.getByPlaceholder("Email").fill(email);
		await page.getByPlaceholder("Password", { exact: true }).fill(password);
		await page.getByPlaceholder("Retype Password").fill(password);
		await page.getByRole("button", { name: "Sign Up" }).click();

		// Signup ends in a full page load of the dashboard, not a client-side route.
		await page.waitForURL("**/dashboard");
		await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();

		await nav.logout();
		await expect(page.getByRole("button", { name: "Login" })).toBeVisible();

		// A protected page without a session bounces back to the login form.
		await page.goto("/buckets");
		await page.waitForURL("**/login");

		await page.getByPlaceholder("Email").fill(email);
		await page.getByPlaceholder("Password").fill(password);
		await page.getByRole("button", { name: "Login" }).click();

		await page.waitForURL("**/dashboard");
		await nav.openAccountMenu();
		await expect(page.getByText(`Signup ${suffix}`)).toBeVisible();
	});

	test("a wrong password is reported on the form", async ({ page, nav, account }) => {
		await nav.open("/login");

		await page.getByPlaceholder("Email").fill(account.email);
		await page.getByPlaceholder("Password").fill("not the password");
		await page.getByRole("button", { name: "Login" }).click();

		// The inline alert carries the server's own message, not a generic one.
		await expect(page.getByText("Login Error")).toBeVisible();
		await expect(page.getByText("Invalid credentials")).toBeVisible();
		await expect(page).toHaveURL(/\/login$/);
	});
});
