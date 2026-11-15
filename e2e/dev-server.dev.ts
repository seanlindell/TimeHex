import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "./support/fixtures";
import { nuxtHasHydrated } from "./support/nav";

/**
 * `pnpm dev` hydrates. Run by `pnpm test:dev` against `nuxt dev`, not by the
 * browser suite (see playwright.dev.config.ts).
 *
 * Under `nuxt dev`, Vite pre-bundles the app's dependencies before it serves
 * any of them. When that fails (a package importing an export its locked
 * dependency does not have, say), the server still renders every page, but it
 * holds the requests for the pre-bundled files forever: no page hydrates, so
 * no button or form works, and the production build the other suites run is
 * fine. Each page here has to hydrate, and the dev server's output must not
 * report a failed pre-bundle.
 *
 * Uncaught page errors are deliberately not checked. A cold start always finds
 * a dependency or two at runtime (Nuxt DevTools' client among them), re-bundles
 * and reloads the page, and the import that was in flight fails with
 * "Failed to fetch dynamically imported module". That is Vite working; a
 * broken pre-bundle hangs instead, which is what the hydration wait catches.
 */

/** Long, because the first request also waits for the pre-bundle and a cold compile. */
const HYDRATION_TIMEOUT_MS = 120_000;

/** What Vite and Rolldown print when pre-bundling fails. */
const PREBUNDLE_FAILURE = /Error during dependency (optimization|scan)|Failed to run dependency|MISSING_EXPORT/;

async function prebundleFailures(): Promise<string[]> {
	const logFile = process.env.E2E_SERVER_LOG;
	if (logFile == null || logFile === "") {
		throw new Error("E2E_SERVER_LOG is not set: run this through `pnpm test:dev`, so that global setup starts the dev server.");
	}
	const log = await readFile(logFile, "utf8");
	return log.split("\n").filter((line) => PREBUNDLE_FAILURE.test(line));
}

/**
 * Opens `path` and waits for it to hydrate, failing as soon as the dev server
 * reports a failed pre-bundle rather than waiting out the timeout for a page
 * that never will.
 */
async function expectHydrated(page: Page, path: string): Promise<void> {
	await page.goto(path);
	const deadline = Date.now() + HYDRATION_TIMEOUT_MS;

	for (;;) {
		// A dev server that re-bundles mid-load reloads the page, which destroys
		// the context an evaluation is running in; that is "not yet".
		if (await page.evaluate(nuxtHasHydrated).catch(() => false)) return;

		const failures = await prebundleFailures();
		const timedOut = Date.now() > deadline;
		if (failures.length > 0 || timedOut) {
			const reason = timedOut ? `did not hydrate within ${HYDRATION_TIMEOUT_MS / 1000}s` : "cannot hydrate";
			throw new Error(
				`${path} ${reason} under nuxt dev. Pre-bundling errors in ${process.env.E2E_SERVER_LOG}:\n${failures.join("\n") || "(none)"}`,
			);
		}

		await page.waitForTimeout(500);
	}
}

test.describe("nuxt dev", () => {
	test.afterEach(async () => {
		expect(await prebundleFailures(), "the dev server reported a failed dependency pre-bundle").toEqual([]);
	});

	test.describe("signed out", () => {
		test.use({ storageState: { cookies: [], origins: [] } });

		test("the login and signup pages hydrate", async ({ page }) => {
			await expectHydrated(page, "/login");
			await page.getByRole("link", { name: /Sign Up/ }).click();
			await expect(page.getByRole("heading", { name: "Sign Up" })).toBeVisible();
		});
	});

	test("the signed-in pages hydrate and respond", async ({ page }) => {
		// The dashboard and the two reports between them load the charting and
		// drag-and-drop libraries, which Vite may only discover on first use.
		for (const path of ["/dashboard", "/monthreport", "/entryquery"]) {
			await expectHydrated(page, path);
		}

		// A hydrated page answers a click.
		await page.getByRole("button", { name: "Create Manual Entry" }).click();
		await expect(page.getByRole("heading", { name: "Create Entry" })).toBeVisible();
	});
});
