import { expect, test } from "./support/fixtures";

/**
 * The legal pages (#124) must be reachable by Paddle's reviewer, who has no
 * account, and by a signed-in user, who must not be sent to the dashboard.
 * Their axe scans live in accessibility.spec.ts.
 */
const PAGES = [
	{ path: "/terms", heading: "Terms of Service" },
	{ path: "/privacy", heading: "Privacy Policy" },
	{ path: "/refund", heading: "Refund Policy" },
	{ path: "/contact", heading: "Contact" },
];

test.describe("signed out", () => {
	test.use({ storageState: { cookies: [], origins: [] } });

	test("every legal page opens without an account and links to the others @mobile", async ({ page, nav }) => {
		for (const { path, heading } of PAGES) {
			await nav.open(path);
			await expect(page).toHaveURL(new RegExp(`${path}$`));
			await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
			const legal = page.getByRole("navigation", { name: "Legal" });
			for (const other of PAGES) {
				await expect(legal.getByRole("link", { name: other.heading, exact: true })).toHaveAttribute("href", other.path);
			}
		}

		// The home page links to them too, and the links navigate.
		await nav.open("/");
		await page.getByRole("navigation", { name: "Legal" }).getByRole("link", { name: "Refund Policy" }).click();
		await expect(page.getByRole("heading", { level: 1, name: "Refund Policy" })).toBeVisible();
	});
});

test("a signed-in user reads the legal pages where they are", async ({ page, nav }) => {
	for (const { path, heading } of PAGES) {
		await nav.open(path);
		await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
		await expect(page).toHaveURL(new RegExp(`${path}$`));
	}
});
