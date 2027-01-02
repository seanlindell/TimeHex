import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium, type BrowserContext, type Page, type Worker } from "@playwright/test";
import { expect, test } from "./support/fixtures";
import { nuxtHasHydrated } from "./support/nav";

/**
 * The browser extension (`extension/`), built for Chrome and loaded into
 * Chromium, against the real server: the pieces no unit test can join up.
 *
 * - Signing in goes through `/connect`, the session, the one-time code and
 *   `POST /api/auth/clienttoken`, with the extension's own origin, so it
 *   proves the CORS answer and the CSRF exemption for extension origins.
 * - A trigger fires on a real navigation and both changes the timer on the
 *   server and redirects the tab.
 * - The open tabs' addresses are kept only while a trigger is on, as /privacy
 *   says and the Chrome Web Store asks.
 * - The popup shows the timer the trigger started and stops it.
 *
 * Needs `pnpm --dir extension build:chrome` first; CI builds it. Locally the
 * spec skips without the build, rather than test a stale one by accident.
 */

const EXTENSION = resolve("extension/.output/chrome-mv3");
const built = existsSync(resolve(EXTENSION, "manifest.json"));

async function launchWithExtension(): Promise<{ context: BrowserContext; extensionId: string; worker: Worker }> {
	// Extensions load only into a persistent context, and headless only in
	// Chromium's own build (the `chromium` channel), not the headless shell.
	const context = await chromium.launchPersistentContext("", {
		channel: "chromium",
		args: [`--disable-extensions-except=${EXTENSION}`, `--load-extension=${EXTENSION}`],
	});
	const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
	return { context, extensionId: new URL(worker.url()).host, worker };
}

/** Whether the background keeps the open tabs' addresses. */
async function watchesTabs(worker: Worker): Promise<boolean> {
	return await worker.evaluate(async () => {
		const { chrome } = globalThis as unknown as { chrome: { storage: { session: { get(key: string): Promise<object> } } } };
		return "tracker" in await chrome.storage.session.get("tracker");
	});
}

async function waitForHydration(page: Page): Promise<void> {
	await page.waitForFunction(nuxtHasHydrated);
}

test.describe("the browser extension", () => {
	test.skip(!built && !process.env.CI, "Build the extension first: pnpm --dir extension build:chrome");
	// Playwright gives every context it launches the suite's options, the
	// worker's `X-Forwarded-For` included, and the server's CORS answer to an
	// extension (rightly) allows no such header; a real browser sends none.
	test.use({ extraHTTPHeaders: {} });

	test("signs in through /connect, runs a trigger, and drives the timer from its popup", async ({ account, api, baseURL }) => {
		test.setTimeout(90_000);
		const bucket = await api.createBucket({ name: "Extension bucket" });
		const { context, extensionId, worker } = await launchWithExtension();

		try {
			// The browser is signed in to TimeHex, as a person approving the extension is.
			const storageState = JSON.parse(readFileSync(account.storageStatePath, "utf8")) as { cookies: Parameters<BrowserContext["addCookies"]>[0] };
			await context.addCookies(storageState.cookies);

			await test.step("sign in through the server's connect page", async () => {
				const options = await context.newPage();
				await options.goto(`chrome-extension://${extensionId}/options.html#account`);
				await options.getByLabel("TimeHex server").fill(baseURL!);
				const approval = context.waitForEvent("page", (page) => page.url().includes("/connect?"));
				await options.getByRole("button", { name: "Sign in with your browser" }).click();

				const connect = await approval;
				await waitForHydration(connect);
				await expect(connect.getByText(/wants to use your TimeHex account/)).toBeVisible();
				await connect.getByRole("button", { name: "Connect", exact: true }).click();

				// The background trades the code for a key, closes the tab and
				// opens its settings, which now show the account.
				await expect.poll(async () => {
					const pages = context.pages().filter((page) => page.url().startsWith(`chrome-extension://${extensionId}/options.html`));
					for (const page of pages) {
						if (await page.getByText("Signed in to").isVisible().catch(() => false)) return true;
					}
					return false;
				}, { timeout: 20_000 }).toBe(true);
				await expect.poll(() => context.pages().some((page) => page.url().includes("/connect/done"))).toBe(false);
				expect((await api.apiKeyNames()).some((name) => name.startsWith("TimeHex extension (Chrome"))).toBe(true);

				// The settings page opened signed out now imports into the account, as a new trigger would go.
				await expect(options.getByText("Signed in to")).toBeVisible();
				await options.getByRole("link", { name: "Triggers", exact: true }).click();
				await expect(options.getByLabel("Imported triggers go")).toHaveValue("synced");

				// Tabs have opened, moved and closed by now, with no trigger to match them against.
				await expect(options.getByText(/reads the address of every page you open/)).toBeVisible();
				expect(await watchesTabs(worker)).toBe(false);
			});

			await test.step("a trigger's times are typed and listed on the account's clock (#356)", async () => {
				await api.setClockFormat("12_hour");
				const options = await context.newPage();
				await options.goto(`chrome-extension://${extensionId}/options.html#triggers`);
				await options.getByLabel("Start from").selectOption("work-hours");
				await options.getByRole("button", { name: "New trigger" }).click();
				await options.getByLabel("Keep it").selectOption("local");

				const until = options.getByRole("group", { name: "Until" });
				await expect(until.getByLabel("Until, hour").locator("option:checked")).toHaveText("5");
				await expect(until.getByLabel("Until, AM or PM")).toHaveValue("PM");
				await until.getByLabel("Until, minute").selectOption("30");
				await until.getByLabel("Until, AM or PM").selectOption("AM");
				await until.getByLabel("Until, hour").selectOption({ label: "11" });
				await options.getByRole("button", { name: "Save" }).click();
				await expect(options.getByText(/between 9:00 AM and 11:30 AM/)).toBeVisible();

				await api.setClockFormat("24_hour");
				await options.reload();
				await expect(options.getByText(/between 09:00 and 11:30/)).toBeVisible();
				await api.setClockFormat("automatic");

				// The saved trigger is on, so the tabs are watched until it is off.
				await expect.poll(() => watchesTabs(worker)).toBe(true);
				const on = options.getByRole("checkbox", { name: / on$/ });
				await on.uncheck();
				await expect.poll(() => watchesTabs(worker)).toBe(false);
				await options.close();
			});

			await test.step("a trigger starts a timer and redirects the tab", async () => {
				const now = Date.now();
				await worker.evaluate(async ({ server, bucketId, at }) => {
					const { chrome } = globalThis as unknown as { chrome: { storage: { local: { set(items: object): Promise<void> } } } };
					await chrome.storage.local.set({
						localTriggers: [{
							Id: "0b6f6a43-1d0e-4c55-8f0e-4b7d0a3c2e19",
							Name: "Terms to privacy",
							Enabled: true,
							Position: 0,
							Definition: {
								version: 1,
								event: "open",
								match: { include: [{ kind: "prefix", value: `${server}/terms` }], exclude: [] },
								conditions: { type: "group", match: "all", conditions: [{ type: "timerRunning", running: false }] },
								actions: [
									{ type: "startTimer", bucketId, tagIds: [], description: "", whenRunning: "switch" },
									{ type: "redirect", url: `${server}/privacy` },
								],
								cooldownMinutes: 0,
							},
							CreatedAt: at,
							UpdatedAt: at,
						}],
					});
				}, { server: baseURL!, bucketId: bucket.Id, at: now });

				const page = await context.newPage();
				await page.goto(`${baseURL}/terms`);
				await expect(page).toHaveURL(`${baseURL}/privacy`, { timeout: 20_000 });
				await expect.poll(async () => (await api.currentFlow()).TimeBucketId, { timeout: 10_000 }).toBe(bucket.Id);
			});

			await test.step("the popup shows the running timer and stops it", async () => {
				const popup = await context.newPage();
				await popup.goto(`chrome-extension://${extensionId}/popup.html`);
				await expect(popup.getByText("Extension bucket")).toBeVisible();
				await popup.getByRole("button", { name: "Stop" }).click();
				await expect(popup.getByText("No timer is running.")).toBeVisible();
				expect((await api.currentFlow()).IsRunning).toBe(false);
			});
		} finally {
			await api.setClockFormat("automatic");
			await context.close();
		}
	});
});
