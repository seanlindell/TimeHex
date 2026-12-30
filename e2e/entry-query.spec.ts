import type { Page } from "@playwright/test";
import { accountNow, accountTime, uniqueSuffix } from "./support/data";
import { expect, test } from "./support/fixtures";

const defaultRangeRoute = "**/api/query/default-range";
const november = { StartTime: 1793505600, EndTime: 1796101200 };
const december = { StartTime: november.EndTime, EndTime: 1798779600 };

async function submitQuery(page: Page) {
	const request = page.waitForRequest((req) => new URL(req.url()).pathname === "/api/query/custom");
	await page.getByRole("button", { name: "Query", exact: true }).click();
	return new URL((await request).url()).searchParams;
}

function savedQuery(page: Page) {
	return page.evaluate(() => JSON.parse(sessionStorage.getItem("customQuery") ?? "null"));
}

test.describe("entry query regressions (GOAL-4, TST-3, USE-7, USE-9, FE-8, COR-9, API-9)", () => {
	test("USE-7: Entry Query includes exact duration/time boundary matches", async ({ request, api }) => {
		const bucket = await api.createBucket({ name: `Bound ${uniqueSuffix()}` });
		const start = accountTime(2, 10, 0);
		const end = accountTime(2, 11, 0); // Exact 3600s duration.
		await api.createEntry({ bucketId: bucket.Id, startTime: start, endTime: end, description: "Exact 1h boundary" });

		const res = await request.get(`/api/query/custom?start=${start}&end=${end}&minDuration=3600&maxDuration=7200&bucketIds=${bucket.Id}&matchRule=bucket_or_all_tags`);
		expect(res.ok()).toBe(true);
		const data = (await res.json()) as { EntryCount: number };

		expect(data.EntryCount).toBe(1);
	});

	test("GOAL-4 / TST-3: default /entryquery filters find a 26-hour entry and allow toggling max duration", async ({ page, nav, api }) => {
		const bucket = await api.createBucket({ name: `Marathon ${uniqueSuffix()}` });
		const description = `Long26h ${uniqueSuffix()}`;
		// End inside the current account month (past or up to 7 days ahead is valid;
		// anchoring 2 minutes after start of month or 1 minute ago guarantees endTime
		// is in the current month and within entryBounds).
		const monthStart = Math.floor(accountNow().startOf("month").toSeconds());
		const end = Math.max(Math.floor(accountNow().toSeconds()) - 60, monthStart + 120);
		const start = end - 26 * 3600;
		const entryId = await api.createEntry({ bucketId: bucket.Id, startTime: start, endTime: end, description });

		try {
			await nav.open("/entryquery");
			await expect(page.getByRole("button", { name: "No maximum" })).toBeVisible();
			await page.getByLabel("Description").fill(description);
			await page.getByRole("button", { name: "Query", exact: true }).click();

			await expect(page.getByText("Total Entries:")).toContainText("1");
			await expect(page.getByText("Total Duration:")).toContainText("26:00:00");

			// Enabling a 1-hour maximum excludes the 26-hour entry; removing it finds it again.
			await page.getByRole("button", { name: "No maximum" }).click();
			await expect(page.getByRole("button", { name: "Remove max duration" })).toBeVisible();
			await page.getByRole("button", { name: "Query", exact: true }).click();
			await expect(page.getByText("Total Entries:")).toContainText("0");

			await page.getByRole("button", { name: "Remove max duration" }).click();
			await expect(page.getByRole("button", { name: "No maximum" })).toBeVisible();
			await page.getByRole("button", { name: "Query", exact: true }).click();
			await expect(page.getByText("Total Entries:")).toContainText("1");
		}
		finally {
			// Remove the 26-hour entry so it does not dominate every heatmap slot
			// for later specs sharing this worker's account.
			await page.request.post("/api/entry/delete", { data: { id: entryId } });
		}
	});

	test("the results list each bucket's and each tag's time and share beside the chart", async ({ page, nav, api }) => {
		const description = `Shares ${uniqueSuffix()}`;
		const [long, short] = [await api.createBucket({ name: `Long ${uniqueSuffix()}` }), await api.createBucket({ name: `Short ${uniqueSuffix()}` })];
		const tag = await api.createTag();
		await api.createEntry({ bucketId: long.Id, startTime: accountTime(0, 8, 0), endTime: accountTime(0, 11, 0), description, tagIds: [tag.Id] });
		await api.createEntry({ bucketId: short.Id, startTime: accountTime(0, 11, 0), endTime: accountTime(0, 12, 0), description });

		await nav.open("/entryquery");
		await page.getByLabel("Description").fill(description);
		await submitQuery(page);
		// Largest first, below the heading row.
		const buckets = page.getByRole("table", { name: "Time per bucket" }).getByRole("row");
		await expect(buckets).toHaveCount(3);
		await expect(buckets.nth(1)).toHaveText(new RegExp(`${long.Code}.*${long.Name}.*3:00:00.*75%`));
		await expect(buckets.nth(2)).toHaveText(new RegExp(`${short.Code}.*${short.Name}.*1:00:00.*25%`));

		await page.getByRole("combobox", { name: "Group Data By" }).click();
		await page.getByRole("option", { name: "Tag" }).click();
		const tags = page.getByRole("table", { name: "Time per tag" }).getByRole("row");
		await expect(tags.nth(1)).toHaveText(new RegExp(`${tag.Code}.*3:00:00.*75%`));
		await expect(tags.nth(2)).toHaveText(/Untagged.*1:00:00.*25%/);
	});

	test("USE-9: Entry Query persists the Include Deleted Buckets toggle across reloads", async ({ page, nav, api }) => {
		const bucket = await api.createBucket({ name: `DelPersist ${uniqueSuffix()}` });
		await page.request.post("/api/bucket/delete", { data: { id: bucket.Id } });

		await nav.open("/entryquery");
		const checkbox = page.getByRole("checkbox", { name: "Include Deleted Buckets" });
		await checkbox.click();
		await expect(checkbox).toBeChecked();

		await page.reload();
		await page.waitForFunction(() => {
			const root = document.getElementById("__nuxt") as (HTMLElement & { __vue_app__?: { config: { globalProperties: { $nuxt?: { isHydrating: boolean } } } } }) | null;
			return root?.__vue_app__?.config.globalProperties.$nuxt?.isHydrating === false;
		});

		await expect(page.getByRole("checkbox", { name: "Include Deleted Buckets" })).toBeChecked();

		// Unchecking persists too.
		await page.getByRole("checkbox", { name: "Include Deleted Buckets" }).click();
		await expect(page.getByRole("checkbox", { name: "Include Deleted Buckets" })).not.toBeChecked();
		await nav.open("/entryquery");
		await expect(page.getByRole("checkbox", { name: "Include Deleted Buckets" })).not.toBeChecked();
	});

	test("FE-8: the entry query remembers 'Include Deleted Buckets'", async ({ page, nav }) => {
		await nav.open("/entryquery");
		const include = page.getByRole("checkbox", { name: "Include Deleted Buckets" });
		await include.click();
		await expect(include).toBeChecked();

		await nav.open("/entryquery");
		await expect(page.getByRole("checkbox", { name: "Include Deleted Buckets" })).toBeChecked();
	});

	test("API-9: GET /api/query/custom refuses malformed params with 400 and accepts omitted duration bounds and legacy decimal timestamps", async ({ request }) => {
		const missing = await request.get("/api/query/custom");
		expect(missing.status()).toBe(400);

		const badStart = await request.get("/api/query/custom?start=abc&end=1700003600");
		expect(badStart.status()).toBe(400);

		const badBucket = await request.get("/api/query/custom?start=1700000000&end=1700003600&bucketIds=3000000000");
		expect(badBucket.status()).toBe(400);

		const validNoDuration = await request.get("/api/query/custom?start=1700000000&end=1700003600");
		expect(validNoDuration.status()).toBe(200);

		// Mixed-version compatibility: an already-open pre-upgrade tab still sends
		// Luxon's fractional endOf("month").toSeconds() until reloaded.
		const legacyDecimalEnd = await request.get("/api/query/custom?start=1700000000&end=1700003599.999&minDuration=0&maxDuration=86399");
		expect(legacyDecimalEnd.status()).toBe(200);
	});

	test("discards an unversioned saved query and uses the server's current month", async ({ page, nav }) => {
		await nav.open("/dashboard");
		await page.evaluate(() => {
			sessionStorage.setItem("customQuery", JSON.stringify({
				startTime: 1793505600,
				endTime: 1793512800,
				description: "Discard this old filter set",
				maxDuration: 86399,
			}));
		});

		await page.route(defaultRangeRoute, (route) => route.fulfill({ json: december }));
		await nav.open("/entryquery");

		await expect(page.getByRole("textbox", { name: "Description" })).toHaveValue("");
		await expect(page.getByRole("button", { name: "No maximum" })).toBeVisible();
		expect(await savedQuery(page)).toBeNull();
		const sent = await submitQuery(page);
		expect(sent.get("start")).toBe(String(december.StartTime));
		expect(sent.get("end")).toBe(String(december.EndTime));
	});

	test("preserves explicit edits on reload and saves Reset as a current-month preset", async ({ page, nav }) => {
		let range = november;
		await page.route(defaultRangeRoute, (route) => route.fulfill({ json: range }));
		await nav.open("/entryquery");
		const description = page.getByRole("textbox", { name: "Description" });
		await description.fill("Keep this filter");

		// Move the start from midnight on November 1 to midnight on November 2.
		await page.getByRole("spinbutton", { name: "day", exact: true }).first().press("ArrowUp");
		const customStart = 1793595600;
		const explicitRange = {
			version: 2,
			rangeMode: "custom",
			startTime: customStart,
			endTime: november.EndTime,
		};
		await expect.poll(() => savedQuery(page)).toMatchObject(explicitRange);

		range = december;
		await nav.open("/entryquery");
		await expect(description).toHaveValue("Keep this filter");
		const restored = await submitQuery(page);
		expect(restored.get("start")).toBe(String(customStart));
		expect(restored.get("end")).toBe(String(november.EndTime));

		await page.getByRole("button", { name: "Reset", exact: true }).click();
		await expect(description).toHaveValue("");
		const reset = await submitQuery(page);
		expect(reset.get("start")).toBe(String(december.StartTime));
		expect(reset.get("end")).toBe(String(december.EndTime));
		const stored = await savedQuery(page);
		expect(stored).toMatchObject({ version: 2, rangeMode: "current_month" });
		expect(stored).not.toHaveProperty("startTime");
		expect(stored).not.toHaveProperty("endTime");
	});

	test("recovers a saved current month after a range lookup failure without saving guessed dates", async ({ page, nav, api }) => {
		const bucket = await api.createBucket({ name: `RangeFallback ${uniqueSuffix()}` });
		await nav.open("/dashboard");
		await page.evaluate(() => {
			sessionStorage.setItem("customQuery", JSON.stringify({
				version: 2,
				rangeMode: "current_month",
				description: "Keep on reload",
			}));
		});
		await page.route(defaultRangeRoute, (route) => route.fulfill({ status: 404 }));
		await nav.open("/entryquery");

		const description = page.getByRole("textbox", { name: "Description" });
		await expect(description).toHaveValue("Keep on reload");
		await page.getByRole("combobox", { name: "Buckets" }).click();
		await page.getByRole("option", { name: bucket.Name, exact: true }).click();
		await page.keyboard.press("Escape");

		const monthStart = accountNow().startOf("month");
		// One date edit still leaves the other bound estimated. The view can
		// query with it, but storage must keep a symbolic range.
		await page.getByRole("spinbutton", { name: "day", exact: true }).first().press("ArrowUp");
		const fallback = await submitQuery(page);
		expect(fallback.get("start")).toBe(String(monthStart.plus({ days: 1 }).toSeconds()));
		expect(fallback.get("end")).toBe(String(monthStart.plus({ months: 1 }).toSeconds()));
		const stored = await savedQuery(page);
		expect(stored).toMatchObject({
			version: 2,
			rangeMode: "current_month",
			timeBucketIds: [bucket.Id],
		});
		expect(stored).not.toHaveProperty("startTime");
		expect(stored).not.toHaveProperty("endTime");

		const serverRange = {
			StartTime: monthStart.plus({ months: 1 }).toSeconds(),
			EndTime: monthStart.plus({ months: 2 }).toSeconds(),
		};
		await page.unroute(defaultRangeRoute);
		await page.route(defaultRangeRoute, (route) => route.fulfill({ json: serverRange }));
		await nav.open("/entryquery");
		await expect(description).toHaveValue("Keep on reload");
		const recovered = await submitQuery(page);
		expect(recovered.get("start")).toBe(String(serverRange.StartTime));
		expect(recovered.get("end")).toBe(String(serverRange.EndTime));
		expect(recovered.get("bucketIds")).toBe(String(bucket.Id));
	});

	test("keeps edits made while Reset is waiting for the server", async ({ page, nav }) => {
		await page.route(defaultRangeRoute, (route) => route.fulfill({ json: november }));
		await nav.open("/entryquery");
		const description = page.getByRole("textbox", { name: "Description" });
		await description.fill("Before Reset");

		await page.unroute(defaultRangeRoute);
		const responseGate = Promise.withResolvers<undefined>();
		await page.route(defaultRangeRoute, async (route) => {
			await responseGate.promise;
			await route.fulfill({ json: december });
		});

		const reset = page.getByRole("button", { name: "Reset", exact: true });
		try {
			const requested = page.waitForRequest((req) => new URL(req.url()).pathname === "/api/query/default-range");
			await reset.click();
			await requested;
			await description.fill("Edited while waiting");
		}
		finally {
			responseGate.resolve(undefined);
		}
		await expect(reset).toBeEnabled();
		await expect(description).toHaveValue("Edited while waiting");
		expect(await savedQuery(page)).toMatchObject({ description: "Edited while waiting" });
		const sent = await submitQuery(page);
		expect(sent.get("start")).toBe(String(november.StartTime));
	});
});

test("large results mount only the selected page of entry cards @mobile", async ({ page, nav }) => {
	const entries = Array.from({ length: 1131 }, (_, i) => ({
		Id: 900000 + i, StartTime: november.StartTime + i * 120, EndTime: november.StartTime + i * 120 + 60,
		TimeBucketId: 1, TimeBucketCode: "T", TimeBucketName: "Test", TimeBucketColor: "#336699",
		Description: "Test entry", Tags: [],
	}));
	await page.route("**/api/query/custom?*", route => route.fulfill({
		json: { Query: entries, EntryCount: entries.length, TotalDuration: 67860, FormattedDuration: "18:51:00" },
	}));
	await nav.open("/entryquery");
	await submitQuery(page);
	await expect(page.getByText("Total Entries:")).toContainText("1131");
	const cards = page.locator('a[href^="/entry/9"]');
	const toggle = page.getByRole("button", { name: "All Entries in Query" });
	await expect(cards).toHaveCount(0);
	await toggle.click();
	await expect(cards).toHaveCount(50);
	const pages = page.getByRole("navigation", { name: "Entry pages" });
	await expect(pages).toContainText("Page 1 of 23");
	await pages.getByRole("button", { name: "Next" }).click();
	await expect(cards.first()).toHaveAttribute("href", "/entry/900050");
	await pages.getByRole("button", { name: "Previous" }).click();
	await expect(cards.first()).toHaveAttribute("href", "/entry/900000");
	await toggle.click();
	await expect(cards).toHaveCount(0);
});

test("the opened list of totals stays open when the next query fails, and closes when one is answered", async ({ page, nav }) => {
	const entries = Array.from({ length: 12 }, (_, i) => ({
		Id: 910000 + i, StartTime: november.StartTime + i * 120, EndTime: november.StartTime + i * 120 + 60,
		TimeBucketId: i + 1, TimeBucketCode: `T${i}`, TimeBucketName: `Test ${i}`, TimeBucketColor: "#336699",
		Description: "Test entry", Tags: [],
	}));
	let failing = false;
	await page.route("**/api/query/custom?*", route => failing
		? route.fulfill({ status: 500, json: { statusMessage: "No answer" } })
		: route.fulfill({ json: { Query: entries, EntryCount: entries.length, TotalDuration: 720, FormattedDuration: "0:12:00" } }));
	await nav.open("/entryquery");
	await submitQuery(page);
	const rows = page.getByRole("table", { name: "Time per bucket" }).getByRole("row");
	await expect(rows).toHaveCount(11);
	await page.getByRole("button", { name: "Show all 12 buckets" }).click();
	await expect(rows).toHaveCount(13);

	failing = true;
	const refused = page.waitForResponse(response => response.url().includes("/api/query/custom") && response.status() === 500);
	await submitQuery(page);
	await refused;
	await expect(page.getByText("Couldn't run query", { exact: true }).first()).toBeVisible();
	await expect(rows).toHaveCount(13);

	failing = false;
	await submitQuery(page);
	await expect(rows).toHaveCount(11);
});
