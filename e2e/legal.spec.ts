import type { Page } from "@playwright/test";
import { expect, test } from "./support/fixtures";

/**
 * The legal pages (#124) must be reachable by Paddle's reviewer, who has no
 * account, and by a signed-in user, who must not be sent to the dashboard.
 * Their app view (`?app=1`, #401) is what the iOS and Android apps open and
 * must not lead to pricing, signup, checkout or external payment domains even
 * when marketing pages are on. Their axe scans live in accessibility.spec.ts.
 */
const PAGES = [
	{ path: "/terms", heading: "Terms of Service" },
	{ path: "/privacy", heading: "Privacy Policy" },
	{ path: "/refund", heading: "Refund Policy" },
	{ path: "/contact", heading: "Contact" },
];

const ALLOWED_APP_LEGAL_PATHS = new Set(PAGES.map((page) => `${page.path}?app=1`));

/**
 * Walks every internal link reachable from `entryPaths` in the app legal view
 * and asserts that no page exposes the public header, pricing, signup,
 * checkout, or any external web link.
 */
async function expectClosedAppLegalGraph(page: Page, nav: { open: (path: string) => Promise<void> }, entryPaths: string[]) {
	const visited = new Set<string>();
	const queue = [...entryPaths];

	while (queue.length > 0) {
		const current = queue.shift()!;
		if (visited.has(current)) continue;
		visited.add(current);

		await nav.open(current);
		await expect(page.locator("[data-public-header]")).toHaveCount(0);
		await expect(page.getByRole("navigation", { name: "Site" })).toHaveCount(0);

		const hrefs = await page.locator("a[href]").evaluateAll((links) =>
			links.map((link) => link.getAttribute("href") ?? ""),
		);
		expect(hrefs.length, `links on ${current}`).toBeGreaterThan(0);

		for (const href of hrefs) {
			if (href.startsWith("mailto:")) continue;
			expect(ALLOWED_APP_LEGAL_PATHS.has(href), `unexpected link ${href} on ${current}`).toBe(true);
			if (!visited.has(href)) queue.push(href);
		}

		// Every legal page's footer keeps the current page marked active.
		const expectedPath = current.split("?")[0]!;
		const currentHeading = PAGES.find((item) => item.path === expectedPath)!.heading;
		await expect(page.getByRole("heading", { level: 1, name: currentHeading })).toBeVisible();
		await expect(
			page.getByRole("navigation", { name: "Legal" }).getByRole("link", { name: currentHeading, exact: true }),
		).toHaveAttribute("aria-current", "page");
	}

	// All four legal pages are reachable from the entry links.
	expect([...visited].sort()).toEqual([...ALLOWED_APP_LEGAL_PATHS].sort());
}

test.describe("signed out", () => {
	test.use({ storageState: { cookies: [], origins: [] } });

	test("every legal page opens without an account and links to the others @mobile", async ({ page, nav }) => {
		for (const { path, heading } of PAGES) {
			await nav.open(path);
			await expect(page).toHaveURL(new RegExp(`${path}$`));
			await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
			await expect(page.locator("[data-public-header]")).toBeVisible();
			await expect(page.getByRole("navigation", { name: "Site" }).getByRole("link", { name: "Pricing" })).toBeVisible();
			const legal = page.getByRole("navigation", { name: "Legal" });
			for (const other of PAGES) {
				await expect(legal.getByRole("link", { name: other.heading, exact: true })).toHaveAttribute("href", other.path);
			}
		}

		// Website visitors keep the Paddle support links on refund and contact.
		for (const path of ["/refund", "/contact"]) {
			await nav.open(path);
			await expect(page.getByRole("link", { name: "paddle.net" })).toHaveAttribute("href", "https://paddle.net");
		}

		// The home page links to them too, and the links navigate.
		await nav.open("/");
		await page.getByRole("navigation", { name: "Legal" }).getByRole("link", { name: "Refund Policy" }).click();
		await expect(page.getByRole("heading", { level: 1, name: "Refund Policy" })).toBeVisible();
	});

	test("the app view hides the header and has no path to pricing, signup or checkout @mobile", async ({ page, nav }) => {
		await expectClosedAppLegalGraph(page, nav, ["/privacy?app=1", "/terms?app=1"]);

		// Following the inline links inside Terms and Contact preserves ?app=1.
		await nav.open("/terms?app=1");
		await page.getByRole("article").getByRole("link", { name: "Privacy Policy" }).click();
		await expect(page).toHaveURL(/\/privacy\?app=1$/);
		await expect(page.locator("[data-public-header]")).toHaveCount(0);

		await nav.open("/terms?app=1");
		await page.getByRole("article").getByRole("link", { name: "Contact page" }).click();
		await expect(page).toHaveURL(/\/contact\?app=1$/);
		await expect(page.locator("[data-public-header]")).toHaveCount(0);
		await expect(page.getByRole("article")).toContainText("paddle.net");
		await expect(page.getByRole("link", { name: "paddle.net" })).toHaveCount(0);

		await page.getByRole("article").getByRole("link", { name: "Refund Policy" }).click();
		await expect(page).toHaveURL(/\/refund\?app=1$/);
		await expect(page.locator("[data-public-header]")).toHaveCount(0);
		await expect(page.getByRole("article")).toContainText("paddle.net");
		await expect(page.getByRole("link", { name: "paddle.net" })).toHaveCount(0);

		// Play Console's account deletion anchor still resolves on the privacy policy.
		await nav.open("/privacy#privacy-delete");
		await expect(page.locator("#privacy-delete")).toBeVisible();
	});
});

test("a signed-in user reads the legal pages where they are", async ({ page, nav }) => {
	for (const { path, heading } of PAGES) {
		await nav.open(path);
		await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
		await expect(page).toHaveURL(new RegExp(`${path}$`));
	}

	await expectClosedAppLegalGraph(page, nav, ["/privacy?app=1", "/terms?app=1"]);
});
