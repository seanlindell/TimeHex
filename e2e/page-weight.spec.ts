import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { Page } from "@playwright/test";
import { accountTime, accountToday, uniqueSuffix } from "./support/data";
import { expect, test } from "./support/fixtures";

/**
 * When the chart engine (echarts) is downloaded. It is over half a megabyte, so
 * a page that shows no chart yet must not wait for it, and a chart should find
 * it already there.
 */

/** Whether one of these scripts holds echarts: it gives its canvas layers this attribute. */
async function includeChartEngine(scripts: Iterable<string>): Promise<boolean> {
	const sources = await Promise.all([...scripts].map((path) => readFile(resolve(".output/public", `.${path}`), "utf8")));
	return sources.some((source) => source.includes("data-zr-dom-id"));
}

/** The scripts this page has requested so far. */
function requestedScripts(page: Page): Set<string> {
	const scripts = new Set<string>();
	page.on("request", (request) => {
		const path = new URL(request.url()).pathname;
		if (path.endsWith(".js")) scripts.add(path);
	});
	return scripts;
}

/** The scripts the page needs to start, as the server's HTML lists them. */
async function firstScripts(page: Page, path: string): Promise<string[]> {
	const html = await (await page.request.get(path)).text();
	const scripts = [...html.matchAll(/<link rel="modulepreload"[^>]* href="([^"]+\.js)"/g)].map((match) => match[1]!);
	expect(scripts.length, `scripts ${path} starts with`).toBeGreaterThan(0);
	return scripts;
}

test("the dashboard loads the day page's chart engine ahead @mobile", async ({ page, nav }) => {
	// The dashboard itself does not wait for it.
	expect(await includeChartEngine(await firstScripts(page, "/dashboard"))).toBe(false);

	const scripts = requestedScripts(page);
	await nav.open("/dashboard");
	await expect.poll(() => includeChartEngine(scripts)).toBe(true);
	await nav.to("Day Summary");
	await expect(page.locator("main canvas")).toBeVisible();
});

test("the day page has the chart engine in its first scripts", async ({ page }) => {
	expect(await includeChartEngine(await firstScripts(page, `/day/${accountToday()}`))).toBe(true);
});

test("entry query starts without the chart engine and loads it before a query needs it @mobile", async ({ page, nav, api }) => {
	const bucket = await api.createBucket({ name: `Weight ${uniqueSuffix()}` });
	await api.createEntry({ bucketId: bucket.Id, startTime: accountTime(0, 9, 0), endTime: accountTime(0, 10, 0) });
	expect(await includeChartEngine(await firstScripts(page, "/entryquery"))).toBe(false);

	const scripts = requestedScripts(page);
	await nav.open("/entryquery");
	await expect.poll(() => includeChartEngine(scripts)).toBe(true);
	await page.getByRole("button", { name: "Query" }).click();
	await expect(page.locator("main canvas")).toBeVisible();
});
