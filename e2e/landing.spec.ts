import type { Page } from "@playwright/test";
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
		await expect(screenshots).toHaveCount(5);
		for (const screenshot of await screenshots.all()) {
			await screenshot.scrollIntoViewIfNeeded();
			await expect.poll(() => screenshot.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
		}

		const sourceLink = page.getByRole("main").getByRole("link", { name: "source code is on GitHub" });
		await expect(sourceLink).toHaveAttribute("href", "https://github.com/seanlindell/TimeHex");

		await page.getByRole("navigation", { name: "Site" }).getByRole("link", { name: "Pricing" }).click();
		await expect(page).toHaveURL(/\/pricing$/);
		await expect(sourceLink).toHaveAttribute("href", "https://github.com/seanlindell/TimeHex");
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

	/** The color modes whose screenshots this page has requested so far. */
	function screenshotModes(page: Page): Set<string> {
		const modes = new Set<string>();
		page.on("request", (request) => {
			const mode = /-(light|dark)\.[^/]*\.webp$/.exec(new URL(request.url()).pathname)?.[1];
			if (mode) modes.add(mode);
		});
		return modes;
	}

	/**
	 * Nuxt sends its prefetch hints in a template and, once the browser is idle,
	 * moves them into the head, where they take effect. The page's scripts always
	 * give it some, so this returns when every hint has been acted on.
	 */
	async function hintsActivated(page: Page): Promise<void> {
		await page.waitForFunction(() => {
			const waiting = document.querySelector<HTMLTemplateElement>("template[data-nuxt-prefetch]")?.content.querySelectorAll("link").length ?? 0;
			return waiting === 0 && document.head.querySelector(":scope > link[rel=prefetch]") !== null;
		});
		await page.waitForLoadState("networkidle");
	}

	async function expectAllScreenshotsDrawn(page: Page): Promise<void> {
		const screenshots = page.getByRole("main").getByRole("img");
		await expect(screenshots).toHaveCount(5);
		for (const screenshot of await screenshots.all()) {
			await screenshot.scrollIntoViewIfNeeded();
			await expect.poll(() => screenshot.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
		}
	}

	test("the landing page downloads the screenshots of the color mode on screen, not both", async ({ page, nav }) => {
		const requested = screenshotModes(page);
		await page.emulateMedia({ colorScheme: "dark" });
		await nav.open("/");
		await hintsActivated(page);
		await expectAllScreenshotsDrawn(page);
		expect([...requested]).toEqual(["dark"]);

		// The system switches mode: the other set comes in, into boxes of the same size.
		const height = () => page.evaluate(() => document.documentElement.scrollHeight);
		const before = await height();
		await page.emulateMedia({ colorScheme: "light" });
		await expect.poll(() => [...requested].sort()).toEqual(["dark", "light"]);
		expect(await height()).toBe(before);
		await expectAllScreenshotsDrawn(page);
	});

	test("the landing page follows a color mode picked in the app over the system's", async ({ page, nav }) => {
		const requested = screenshotModes(page);
		await page.emulateMedia({ colorScheme: "light" });
		await page.addInitScript(() => localStorage.setItem("nuxt-color-mode", "dark"));
		await nav.open("/");
		await hintsActivated(page);
		await expectAllScreenshotsDrawn(page);
		expect([...requested]).toEqual(["dark"]);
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

	test("with the marketing pages off, the home page is short and nothing mentions the price", async ({ page, nav }) => {
		await nav.openWithoutMarketingPages("/");
		await expect(page.getByRole("heading", { level: 1, name: "Take back your time." })).toBeVisible();
		await expect(page.getByRole("main").getByRole("link", { name: "Create an account" })).toBeVisible();
		await expect(page.getByRole("main").getByRole("link", { name: "Log in" })).toBeVisible();
		await expect(page.getByRole("main").getByRole("img")).toHaveCount(0);
		await expect(page.getByRole("link", { name: /pricing/i })).toHaveCount(0);
		await expect(page.locator("body")).not.toContainText("$");

		await nav.openWithoutMarketingPages("/terms");
		await expect(page.getByRole("heading", { level: 1, name: "Terms of Service" })).toBeVisible();
		await expect(page.getByRole("link", { name: /pricing/i })).toHaveCount(0);

		await nav.openWithoutMarketingPages("/pricing");
		await expect(page.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible();
	});

	test("an instance with signups closed offers none", async ({ page, nav }) => {
		// Answered in the browser, so reach the page by a client-side navigation.
		let requests = 0;
		await page.route("**/api/auth/signup", (route) => {
			requests++;
			return route.fulfill({ json: { Enabled: false } });
		});
		await nav.open("/confirmemailchange");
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
