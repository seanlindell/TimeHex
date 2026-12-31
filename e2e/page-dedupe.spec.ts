import { accountNow, uniqueSuffix } from "./support/data";
import { expect, test } from "./support/fixtures";

/**
 * Page loads reuse SSR data instead of asking the server for the same timer,
 * catalog, or day entries again in the browser (#396).
 */

test.describe("page-load request deduplication (#396)", () => {
	test.use({ failOnHydrationMismatch: true });

	test("day page renders entries with tags without browser refetches of entries, timer, buckets, or tags", async ({ page, nav, api }) => {
		const day = accountNow().minus({ days: 5 }).startOf("day");
		const isoDate = day.toISODate()!;
		const start = Math.floor(day.set({ hour: 10 }).toSeconds());
		const bucket = await api.createBucket();
		const tag = await api.createTag();
		const description = `Dedupe entry ${uniqueSuffix()}`;
		await api.createEntry({
			bucketId: bucket.Id,
			startTime: start,
			endTime: start + 3600,
			description,
			tagIds: [tag.Id],
		});

		const browserApiCalls: string[] = [];
		page.on("request", (req) => {
			const pathname = new URL(req.url()).pathname;
			if (pathname.startsWith("/api/")) browserApiCalls.push(pathname);
		});

		await nav.open(`/day/${isoDate}`);
		await expect(page.getByText(description)).toBeVisible();
		await expect(page.locator("#entries").getByText(tag.Code)).toBeVisible();

		expect(browserApiCalls).not.toContain("/api/entry/summary");
		expect(browserApiCalls).not.toContain("/api/flow/current");
		expect(browserApiCalls).not.toContain("/api/bucket/all");
		expect(browserApiCalls).not.toContain("/api/tag/all");
	});

	test("dashboard with timer widget does not issue extra browser timer reads on load", async ({ page, nav, api }) => {
		const widgets = await api.getWidgets();
		const bucket = await api.createBucket();
		try {
			await api.setWidgets([{ widgetType: "current-flow", config: null }]);
			await api.startFlow({ bucketId: bucket.Id, startTime: Math.floor(Date.now() / 1000) - 300, description: "Widget timer" });

			const timerCalls: string[] = [];
			page.on("request", (req) => {
				const pathname = new URL(req.url()).pathname;
				if (pathname === "/api/flow/current") timerCalls.push(pathname);
			});

			await nav.open("/dashboard");
			await expect(page.locator("header")).toContainText("Widget timer");
			await expect(page.locator("main")).toContainText("Widget timer");
			expect(timerCalls).toEqual([]);
		} finally {
			await api.discardFlow(bucket.Id);
			await api.setWidgets(widgets);
		}
	});

	test("a failed background poll leaves the forgotten-timer Stop at dialog open", async ({ page, nav, api, request }) => {
		const bucket = await api.createBucket();
		const startTime = Math.floor(Date.now() / 1000) - 10 * 3600;
		expect((await (await request.post("/api/flow/new", { data: { timeBucketId: bucket.Id, startTime } })).json()).Success).toBe(true);
		try {
			await page.clock.install({ time: new Date() });
			await nav.open("/dashboard");
			const banner = page.getByRole("region", { name: "Timer reminder" });
			await expect(banner).toBeVisible();

			await banner.getByRole("button", { name: "Stop at…", exact: true }).click();
			const dialog = page.getByRole("dialog", { name: "Stop timer at…" });
			await expect(dialog).toBeVisible();

			// Header's 30-second background poll fails while the guard's dialog is open.
			await page.route("**/api/flow/current", (route) => route.fulfill({ status: 500, body: "poll failed" }));
			const failedPoll = page.waitForResponse((res) => res.url().endsWith("/api/flow/current") && res.status() === 500);
			await page.clock.fastForward("00:31");
			await failedPoll;

			await expect(dialog).toBeVisible();
			await page.unroute("**/api/flow/current");
		} finally {
			await api.discardFlow(bucket.Id);
		}
	});
});
