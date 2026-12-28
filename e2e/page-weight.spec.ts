import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { Page } from "@playwright/test";
import { accountTime, accountToday, uniqueSuffix } from "./support/data";
import { expect, test } from "./support/fixtures";

/**
 * When the chart engine (echarts) is downloaded. It is over half a megabyte, so
 * a page that shows no chart yet must not wait for it, and a chart should find
 * it already there.
 */

const checked = new Map<string, Promise<boolean>>();

/** Whether this built script holds echarts: it gives its canvas layers this attribute. */
function isChartEngine(path: string): Promise<boolean> {
	let result = checked.get(path);
	if (!result) {
		result = readFile(resolve(".output/public", `.${path}`), "utf8").then((source) => source.includes("data-zr-dom-id"));
		checked.set(path, result);
	}
	return result;
}

async function includeChartEngine(scripts: Iterable<string>): Promise<boolean> {
	return (await Promise.all([...scripts].map(isChartEngine))).includes(true);
}

/** The path of the script that holds echarts. */
async function chartEnginePath(): Promise<string> {
	const paths = (await readdir(".output/public/_nuxt")).filter((name) => name.endsWith(".js")).map((name) => `/_nuxt/${name}`);
	const engines = [];
	for (const path of paths) if (await isChartEngine(path)) engines.push(path);
	expect(engines, "scripts that hold echarts").toHaveLength(1);
	return engines[0]!;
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

test("entry query keeps the chart's place while the chart engine is on its way", async ({ page, nav, api }) => {
	const description = `Late ${uniqueSuffix()}`;
	const bucket = await api.createBucket({ name: description });
	await api.createEntry({ bucketId: bucket.Id, startTime: accountTime(0, 9, 0), endTime: accountTime(0, 10, 0), description });

	let release = () => {};
	const released = new Promise<void>((done) => (release = done));
	await page.route(`**${await chartEnginePath()}`, async (route) => {
		await released;
		await route.continue();
	});
	await nav.open("/entryquery");
	// Only this entry: the tests of a worker share an account, and more buckets make a taller legend.
	await page.getByLabel("Description").fill(description);
	await page.getByRole("button", { name: "Query" }).click();
	await expect(page.getByText("Total Entries:")).toBeVisible();

	const entries = page.getByRole("button", { name: "All Entries in Query" });
	// From the top of the document: the browser may scroll to make up for a move.
	const top = () => entries.evaluate((element) => element.getBoundingClientRect().top + window.scrollY);
	const before = await top();
	await expect(page.locator("main canvas")).toHaveCount(0);
	const placeholder = (await page.locator("main [class~='aspect-square']").boundingBox())!;
	expect(placeholder.height, "the placeholder's height").toBe(325);
	const gapBefore = (await entries.boundingBox())!.y - (placeholder.y + placeholder.height);

	release();
	const chart = page.locator("main canvas");
	await expect(chart).toBeVisible();
	// Only the legend, which comes with the chart, adds to what was below the box.
	const box = (await chart.boundingBox())!;
	const legend = (await entries.boundingBox())!.y - (box.y + box.height) - gapBefore;
	expect(legend, "the legend's height").toBeLessThan(60);
	expect(Math.abs((await top()) - before), "how far the entries moved").toBeLessThanOrEqual(legend + 1);
});

test("entry query says so when the chart cannot be loaded, and still lists the entries", async ({ page, nav, api }) => {
	const description = `Chartless ${uniqueSuffix()}`;
	const bucket = await api.createBucket();
	await api.createEntry({ bucketId: bucket.Id, startTime: accountTime(0, 9, 0), endTime: accountTime(0, 10, 0), description });

	await page.route(`**${await chartEnginePath()}`, (route) => route.abort());
	await nav.open("/entryquery");
	// Only this entry: with more than a page of them it might not be on the first.
	await page.getByLabel("Description").fill(description);
	await page.getByRole("button", { name: "Query" }).click();
	await expect(page.getByRole("alert").filter({ hasText: "Couldn't load the chart" })).toBeVisible();

	await page.getByRole("button", { name: "All Entries in Query" }).click();
	await expect(page.getByText(description)).toBeVisible();
});
