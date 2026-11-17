import { defineConfig, devices } from "@playwright/test";
import { ACCOUNT_TIMEZONE } from "./e2e/support/data";

/**
 * The dev-server check: `pnpm test:dev`. See "The dev-server check" in
 * CLAUDE.md.
 *
 * The browser suite (playwright.config.ts) runs the production build, which
 * never pre-bundles dependencies; this runs `nuxt dev`, where Vite does, and
 * where a dependency that cannot be pre-bundled leaves every page served but
 * never hydrated. It shares the suite's database setup, fixtures and
 * helpers, and takes only the `*.dev.ts` files in e2e/, which the browser
 * suite's default match leaves alone.
 */
export default defineConfig({
	testDir: "./e2e",
	testMatch: "**/*.dev.ts",
	globalSetup: "./e2e/dev-global-setup.ts",
	outputDir: "./test-results",
	// One worker: the dev server compiles each page on its first request, and
	// parallel first requests only make each other slower.
	workers: 1,
	forbidOnly: !!process.env.CI,
	// A cold dev server compiles every page it is asked for, and the first one
	// waits for Vite's dependency pre-bundling too.
	timeout: 300_000,
	reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : [["list"], ["html", { open: "on-failure" }]],
	use: {
		timezoneId: ACCOUNT_TIMEZONE,
		locale: "en-US",
		trace: "retain-on-failure",
		screenshot: "only-on-failure",
	},
	projects: [
		{ name: "dev", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } },
		{
			// A phone renders different markup from the server wherever a size
			// is read from the window width in script (#246), so the tests
			// tagged @mobile hydrate at this width as well.
			name: "dev-mobile",
			use: { ...devices["Pixel 5"] },
			grep: /@mobile/,
		},
	],
});
