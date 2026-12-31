import { defineConfig, devices } from "@playwright/test";
import { ACCOUNT_TIMEZONE } from "./e2e/support/data";

/**
 * The browser smoke suite: `pnpm test:e2e`. See "The browser suite" in
 * CLAUDE.md for what it covers and how to read a failure.
 *
 * No `baseURL` and no `webServer` here on purpose. Global setup starts the app
 * on a port nobody else has, and the fixtures read the address it publishes —
 * see e2e/global-setup.ts for why `webServer` cannot do that job.
 */
export default defineConfig({
	// Explicit, because the default test match would sweep in every Vitest file
	// under test/ and test-integration/ as well.
	testDir: "./e2e",
	globalSetup: "./e2e/global-setup.ts",
	outputDir: "./test-results",
	fullyParallel: true,
	forbidOnly: !!process.env.CI,
	retries: process.env.CI ? 1 : 0,
	// Two everywhere. Playwright's default, half the cores, leaves too little of
	// the machine for the other agents that share it.
	workers: 2,
	reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : [["list"], ["html", { open: "on-failure" }]],
	use: {
		// Signup saves the browser's zone as the account's; pinning it is what
		// makes "today" the same day for the test and the app. See data.ts.
		timezoneId: ACCOUNT_TIMEZONE,
		locale: "en-US",
		// A trace of the failing attempt itself, not only of a retry.
		trace: "retain-on-failure",
		screenshot: "only-on-failure",
		video: "retain-on-failure",
	},
	projects: [
		{
			name: "desktop",
			use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } },
		},
		{
			// Below 768px the sidebar is gone and navigation lives in the header
			// popover; the tests tagged @mobile are the ones where that matters.
			name: "mobile",
			use: { ...devices["Pixel 5"] },
			grep: /@mobile/,
		},
	],
});
