import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { Page } from "@playwright/test";
import { accountTime, accountToday, uniqueSuffix } from "./support/data";
import { expect, test } from "./support/fixtures";

/**
 * The chart engine (echarts) is over half a megabyte, so only a page that draws
 * a chart, or a visitor about to open one, may download it. Three things keep it
 * that way: no prefetch hint (`build:manifest` in nuxt.config.ts), links to the
 * day page that load on interaction, and a chart Entry Query loads on demand.
 */

/** The names of the scripts this page has requested so far. */
function requestedScripts(page: Page): Set<string> {
	const scripts = new Set<string>();
	page.on("request", (request) => {
		const path = new URL(request.url()).pathname;
		if (path.endsWith(".js")) scripts.add(path);
	});
	return scripts;
}

/** Whether one of them holds this text, read from the build: their own names are hashes. */
async function include(scripts: Set<string>, text: string): Promise<boolean> {
	const sources = await Promise.all([...scripts].map((path) => readFile(resolve(".output/public", `.${path}`), "utf8")));
	return sources.some((source) => source.includes(text));
}

/** echarts gives its canvas layers this attribute. */
const includesChartEngine = (scripts: Set<string>) => include(scripts, "data-zr-dom-id");

test("the chart engine is downloaded for a chart, not for every page", async ({ page, nav }) => {
	const scripts = requestedScripts(page);
	await nav.open("/dashboard");
	// The browser fetches ahead when it is idle: Nuxt's hints, then the pages the
	// sidebar links to, in order. Month Report comes last, after the day page.
	await expect.poll(() => include(scripts, "Month Report — ")).toBe(true);
	await page.waitForLoadState("networkidle");
	expect(await includesChartEngine(scripts), "on the dashboard").toBe(false);

	// The calendar links to the day page from every cell.
	await nav.to("Month Report");
	await expect(page.getByRole("main").locator("a[href^='/day/']").first()).toBeVisible();
	await page.waitForLoadState("networkidle");
	expect(await includesChartEngine(scripts), "on the month report").toBe(false);

	// Pointing at the link is enough to load the day page and its chart.
	await page.getByRole("link", { name: "Day Summary", exact: true }).hover();
	await expect.poll(() => includesChartEngine(scripts)).toBe(true);
	await nav.to("Day Summary");
	await expect(page.locator("main canvas")).toBeVisible();
});

test("a page that draws a chart has the engine in its first requests", async ({ page, nav }) => {
	await nav.open(`/day/${accountToday()}`);
	const preloaded = await page.locator("link[rel=modulepreload]").evaluateAll((links) => links.map((link) => new URL((link as HTMLLinkElement).href).pathname));
	expect(await includesChartEngine(new Set(preloaded))).toBe(true);
	await expect(page.locator("main canvas")).toBeVisible();
});

test("entry query downloads the chart engine for a query, not with the page", async ({ page, nav, api }) => {
	const description = `Weight ${uniqueSuffix()}`;
	const bucket = await api.createBucket();
	await api.createEntry({ bucketId: bucket.Id, startTime: accountTime(0, 9, 0), endTime: accountTime(0, 10, 0), description });

	const scripts = requestedScripts(page);
	await nav.open("/entryquery");
	await expect(page.getByLabel("Description")).toBeVisible();
	await page.waitForLoadState("networkidle");
	expect(await includesChartEngine(scripts)).toBe(false);

	await page.getByLabel("Description").fill(description);
	await expect.poll(() => includesChartEngine(scripts)).toBe(true);
	await page.getByRole("button", { name: "Query" }).click();
	await expect(page.locator("main canvas")).toBeVisible();
});
