import { expect, test } from "./support/fixtures";

/**
 * The landing and pricing pages (#123): what a visitor, and Paddle's domain
 * reviewer, can read without an account. Their axe scans live in
 * accessibility.spec.ts.
 */
test.describe("signed out", () => {
	test.use({ storageState: { cookies: [], origins: [] } });

	test("a visitor gets from the landing page to the price, the policies and signup @mobile", async ({ page, nav }) => {
		await nav.open("/");
		await expect(page.getByRole("heading", { level: 1, name: "Take back your time." })).toBeVisible();

		// Every screenshot is a file the server has, not a broken image.
		const screenshots = page.getByRole("main").getByRole("img");
		await expect(screenshots).toHaveCount(6);
		for (const screenshot of await screenshots.all()) {
			await screenshot.scrollIntoViewIfNeeded();
			await expect.poll(() => screenshot.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
		}

		await page.getByRole("navigation", { name: "Site" }).getByRole("link", { name: "Pricing" }).click();
		await expect(page).toHaveURL(/\/pricing$/);
		const plan = page.getByRole("region", { name: "TimeHex hosted" });
		await expect(plan).toContainText("$25 per year");
		await expect(plan).toContainText("30-day money-back guarantee");
		// No checkout exists yet (#133), so the page says so and offers none.
		await expect(plan).toContainText("Subscriptions aren't open yet.");
		await expect(page.getByRole("link", { name: /buy|subscribe|checkout/i })).toHaveCount(0);
		await expect(page.getByRole("navigation", { name: "Legal" }).getByRole("link")).toHaveCount(4);

		await plan.getByRole("link", { name: "Create an account" }).click();
		await expect(page).toHaveURL(/\/signup$/);
	});

	test("the public pages fit a 320px screen", async ({ page, nav }) => {
		await page.setViewportSize({ width: 320, height: 640 });
		for (const path of ["/", "/pricing", "/contact"]) {
			await nav.open(path);
			const heading = await page.getByRole("heading", { level: 1 }).boundingBox();
			expect(heading!.x, `heading on ${path}`).toBeGreaterThanOrEqual(0);
			expect(heading!.x + heading!.width, `heading on ${path}`).toBeLessThanOrEqual(320);
			expect(await page.evaluate(() => document.documentElement.scrollWidth), `width of ${path}`).toBeLessThanOrEqual(320);
		}
	});

	test("an instance with signups closed offers none", async ({ page, nav }) => {
		// Answered in the browser, so reach the page by a client-side navigation.
		let requests = 0;
		await page.route("**/api/auth/signup", (route) => {
			requests++;
			return route.fulfill({ json: { Enabled: false } });
		});
		await nav.open("/apidocumentation");
		await page.evaluate(() => (window as unknown as { useNuxtApp: () => { $router: { push: (path: string) => Promise<void> } } }).useNuxtApp().$router.push("/pricing"));
		await expect(page.getByText("New sign-ups are closed right now.")).toBeVisible();
		await expect(page.getByRole("link", { name: /sign up|create an account/i })).toHaveCount(0);
		await expect(page.getByRole("link", { name: "Log in" })).toBeVisible();
		// The header and the call to action share one request.
		expect(requests).toBe(1);
	});
});

test("a signed-in user can read the pricing page and go back to the app", async ({ page, nav }) => {
	await nav.open("/pricing");
	await expect(page.getByRole("heading", { level: 1, name: "One plan, every feature" })).toBeVisible();
	await page.getByRole("navigation", { name: "Site" }).getByRole("link", { name: "Dashboard" }).click();
	await expect(page).toHaveURL(/\/dashboard$/);
});
