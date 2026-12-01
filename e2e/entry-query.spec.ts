import { accountNow, accountTime, uniqueSuffix } from "./support/data";
import { expect, test } from "./support/fixtures";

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

	test("migrates a legacy pre-upgrade sessionStorage query and supports Reset", async ({ page, nav, api }) => {
		const bucket = await api.createBucket({ name: `Legacy ${uniqueSuffix()}` });
		const description = `Legacy26h ${uniqueSuffix()}`;
		const now = accountNow();
		const monthStart = Math.floor(now.startOf("month").toSeconds());
		const end = Math.max(Math.floor(now.toSeconds()) - 60, monthStart + 120);
		const start = end - 26 * 3600;
		const entryId = await api.createEntry({ bucketId: bucket.Id, startTime: start, endTime: end, description });

		try {
			// Seed the exact pre-upgrade sessionStorage shape before opening /entryquery.
			const legacyPayload = {
				startTime: now.startOf("month").toSeconds(),
				endTime: now.endOf("month").toSeconds(), // fractional .999
				description,
				timeBucketIds: [bucket.Id],
				minDuration: 0,
				maxDuration: 23 * 3600 + 59 * 60 + 59,
				tagIds: [],
				matchRule: "bucket_or_all_tags",
			};
			await nav.open("/dashboard");
			await page.evaluate((payload) => {
				sessionStorage.setItem("customQuery", JSON.stringify(payload));
			}, legacyPayload);

			await nav.open("/entryquery");
			// Legacy 86399 cap migrated to "No maximum"; explicit description preserved.
			const descriptionInput = page.getByRole("textbox", { name: "Description" });
			await expect(page.getByRole("button", { name: "No maximum" })).toBeVisible();
			await expect(descriptionInput).toHaveValue(description);

			await page.getByRole("button", { name: "Query", exact: true }).click();
			await expect(page.getByText("Total Entries:")).toContainText("1");
			await expect(page.getByText("Total Duration:")).toContainText("26:00:00");

			// Reset fetches a fresh default range and clears explicit filters.
			await page.getByRole("button", { name: "Reset", exact: true }).click();
			await expect(descriptionInput).toHaveValue("");
			await expect(page.getByRole("button", { name: "No maximum" })).toBeVisible();
		}
		finally {
			await page.request.post("/api/entry/delete", { data: { id: entryId } });
			await page.evaluate(() => sessionStorage.removeItem("customQuery"));
		}
	});

	test("preserves an explicitly edited Start Time during legacy migration and handles Reset / default-range failure gracefully", async ({ page, nav, api }) => {
		const bucket = await api.createBucket({ name: `KeepStart ${uniqueSuffix()}` });
		const description = `CustomStart ${uniqueSuffix()}`;
		const now = accountNow();
		const customStart = Math.floor(now.startOf("month").plus({ days: 5, hours: 9 }).toSeconds());

		try {
			// Finding 1: user edited only Start Time while leaving legacy .999 End Time.
			const legacyStartEdited = {
				startTime: customStart,
				endTime: now.endOf("month").toSeconds(),
				description,
				timeBucketIds: [bucket.Id],
				minDuration: 0,
				maxDuration: 23 * 3600 + 59 * 60 + 59,
				tagIds: [],
				matchRule: "bucket_or_all_tags",
			};
			await nav.open("/dashboard");
			await page.evaluate((payload) => {
				sessionStorage.setItem("customQuery", JSON.stringify(payload));
			}, legacyStartEdited);

			// Finding 4: even if /api/query/default-range returns 404 (e.g. rolling deploy),
			// catalogs and saved filters still load and the edited Start Time is preserved.
			await page.route("**/api/query/default-range**", (route) =>
				route.fulfill({ status: 404, json: { statusMessage: "Not found" } }),
			);
			await nav.open("/entryquery");
			await expect(page.getByRole("textbox", { name: "Description" })).toHaveValue(description);
			await expect(page.getByRole("button", { name: "No maximum" })).toBeVisible();

			const customQueryReq = page.waitForRequest((req) => req.url().includes("/api/query/custom"));
			await page.getByRole("button", { name: "Query", exact: true }).click();
			const sentUrl = new URL((await customQueryReq).url());
			expect(Number(sentUrl.searchParams.get("start"))).toBe(customStart);

			// Finding 3: Reset fetches a fresh range from /api/query/default-range rather than
			// reusing the range captured at mount (e.g. after midnight into a new month).
			const nextMonthStart = Math.floor(now.startOf("month").plus({ months: 1 }).toSeconds());
			const monthAfterStart = Math.floor(now.startOf("month").plus({ months: 2 }).toSeconds());
			await page.unroute("**/api/query/default-range**");
			await page.route("**/api/query/default-range**", (route) =>
				route.fulfill({ status: 200, json: { StartTime: nextMonthStart, EndTime: monthAfterStart } }),
			);

			await page.getByRole("button", { name: "Reset", exact: true }).click();
			await expect(page.getByRole("textbox", { name: "Description" })).toHaveValue("");

			const afterResetReq = page.waitForRequest((req) => req.url().includes("/api/query/custom"));
			await page.getByRole("button", { name: "Query", exact: true }).click();
			const resetUrl = new URL((await afterResetReq).url());
			expect(Number(resetUrl.searchParams.get("start"))).toBe(nextMonthStart);
			expect(Number(resetUrl.searchParams.get("end"))).toBe(monthAfterStart);
		}
		finally {
			await page.unroute("**/api/query/default-range**");
			await page.evaluate(() => sessionStorage.removeItem("customQuery"));
		}
	});
});
