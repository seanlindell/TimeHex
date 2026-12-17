import { expect, test } from "./support/fixtures";

/**
 * The pages an email-change link opens (#319). They act only when the button
 * is pressed, so a mail scanner that opens a link changes nothing: not the
 * confirmation (a mistyped address's owner must not be able to take the
 * account by having their scanner fetch it) and not the cancel (which signs
 * the account out). This instance has no email provider, so no real request
 * can be made here; the service and integration suites cover the swap.
 */
test.describe("signed out", () => {
	test.use({ storageState: { cookies: [], origins: [] } });

	test("the confirmation page waits for its button, then explains an unknown link @mobile", async ({ page, nav }) => {
		let posted = 0;
		page.on("request", (request) => {
			if (request.url().includes("/api/email/confirmEmailChange")) posted += 1;
		});
		await nav.open("/confirmemailchange?token=not-a-real-token");
		await expect(page.getByRole("heading", { level: 2, name: "Confirm New Email" })).toBeVisible();
		expect(posted).toBe(0);

		await page.getByRole("button", { name: "Confirm Email Change" }).click();

		await expect(page.getByRole("alert")).toContainText("This confirmation link is not valid");
		expect(posted).toBe(1);
	});

	test("the cancel page waits for its button, then says there is nothing to cancel @mobile", async ({ page, nav }) => {
		await nav.open("/cancelemailchange?token=not-a-real-token");
		await expect(page.getByRole("heading", { level: 2, name: "Cancel Email Change" })).toBeVisible();

		await page.getByRole("button", { name: "Cancel Email Change" }).click();

		await expect(page.getByRole("alert")).toContainText("There is no pending email change for this link");
		await expect(page.getByRole("link", { name: "Contact support" })).toHaveAttribute("href", "/contact");
	});

	test("a link without its token says so and offers no button", async ({ page, nav }) => {
		await nav.open("/confirmemailchange");
		await expect(page.getByRole("alert")).toContainText("missing its token");
		await expect(page.getByRole("button", { name: "Confirm Email Change" })).toHaveCount(0);
	});
});
