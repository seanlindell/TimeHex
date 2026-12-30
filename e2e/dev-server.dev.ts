import { readFile } from "node:fs/promises";
import { accountNow, accountTime, accountToday } from "./support/data";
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
 * Every page here must also hydrate without a mismatch (#246). Under
 * `nuxt dev` Vue compares every attribute as it hydrates and reports any that
 * differ; a production build compares none, so a `style` sized from the
 * window width on one side only passes the browser suite silently. See
 * support/hydration.ts.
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
	// An error page hydrates as well as any other, so the answer has to be one.
	const response = await page.goto(path);
	expect(response?.ok(), `${path} answered ${response?.status()}`).toBe(true);
	const deadline = Date.now() + HYDRATION_TIMEOUT_MS;

	for (;;) {
		// A dev server that re-bundles mid-load reloads the page, which destroys
		// the context an evaluation is running in; that is "not yet".
		if (await page.evaluate(nuxtHasHydrated).catch(() => false)) {
			// `goto` follows redirects, and a page can redirect once it runs: the
			// page that hydrated has to be the one asked for.
			const actual = new URL(page.url());
			expect(actual.pathname + actual.search, `${path} ended up at ${page.url()}`).toBe(path);
			return;
		}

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
	test.use({ failOnHydrationMismatch: true });

	test.afterEach(async () => {
		expect(await prebundleFailures(), "the dev server reported a failed dependency pre-bundle").toEqual([]);
	});

	test.describe("signed out", () => {
		test.use({ storageState: { cookies: [], origins: [] } });

		test("the landing and pricing pages hydrate without a mismatch @mobile", async ({ page }) => {
			for (const path of ["/", "/pricing", "/privacy?app=1", "/terms?app=1"]) await expectHydrated(page, path);
		});

		test("the login and signup pages hydrate", async ({ page }) => {
			await expectHydrated(page, "/login");
			await page.getByRole("link", { name: /Sign Up/ }).click();
			await expect(page.getByRole("heading", { name: "Sign Up" })).toBeVisible();

			// Reached by a link, the page is rendered in the browser, not hydrated: it
			// is opened directly too, so its server-rendered HTML is checked.
			await expectHydrated(page, "/signup");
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

	// The pages that sized things from the window width in script (#246). A
	// phone and a desktop each disagreed with the server on a different one.
	test("the goals, tags and day pages hydrate without a mismatch @mobile", async ({ page, api }) => {
		const bucket = await api.createBucket();
		const tag = await api.createTag();
		const goal = await api.createGoal({ bucketIds: [bucket.Id], minimumSeconds: 3600 });
		await api.createEntry({ bucketId: bucket.Id, startTime: accountTime(0, 9, 0), endTime: accountTime(0, 10, 0), tagIds: [tag.Id] });

		await expectHydrated(page, "/goals");
		await expect(page.getByRole("link", { name: new RegExp(`Edit goal ${goal.Code}`) })).toBeVisible();

		await expectHydrated(page, "/tags");
		await expect(page.getByRole("link", { name: new RegExp(`Edit tag ${tag.Code}`) })).toBeVisible();

		await expectHydrated(page, `/day/${accountToday()}`);
		await expect(page.getByRole("link", { name: new RegExp(`^Edit goal .*${goal.Name}`) })).toBeVisible();
	});
});

// The clock setting (#356) is in the page the server renders, so the server and
// the browser must write every time of day alike, whatever the browser's locale.
for (const [clockFormat, locale, time, noon] of [
	["24_hour", "en-US", "15:05", "12:00"],
	["12_hour", "de-DE", "3:05 PM", "12p"],
	["automatic", "de-DE", "3:05 PM", "12p"],
] as const) {
	test.describe(`the ${clockFormat} clock in a ${locale} browser`, () => {
		test.use({ locale, failOnHydrationMismatch: true });

		test("#356: the pages that show times hydrate without a mismatch", async ({ page, api }) => {
			const bucket = await api.createBucket();
			const yesterday = accountNow().minus({ days: 1 }).toISODate();
			const id = await api.createEntry({ bucketId: bucket.Id, startTime: accountTime(1, 15, 5), endTime: accountTime(1, 16, 10) });
			await api.setClockFormat(clockFormat);
			try {
				for (const path of ["/dashboard", "/monthreport", "/entryquery", "/settings", `/entry/${id}`]) await expectHydrated(page, path);
				await expectHydrated(page, `/day/${yesterday}`);
				await expect(page.getByRole("link").filter({ hasText: bucket.Code }).filter({ hasText: time })).toBeVisible();
				// Under the strip the server renders, too.
				await expect(page.getByText(noon, { exact: true })).toBeVisible();
			} finally {
				await api.setClockFormat("automatic");
			}
		});
	});
}

test.describe("day heading in a different browser locale", () => {
	test.use({ locale: "fr-FR", failOnHydrationMismatch: true });

	test("FE-4: the day heading hydrates in the same language as the server", async ({ page }) => {
		await expectHydrated(page, "/day/2026-11-01");
		await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sunday, November 1, 2026");
	});
});
