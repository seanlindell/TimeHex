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

	test("API-9: GET /api/query/custom refuses malformed params with 400 and accepts omitted duration bounds", async ({ request }) => {
		const missing = await request.get("/api/query/custom");
		expect(missing.status()).toBe(400);

		const badStart = await request.get("/api/query/custom?start=abc&end=1700003600");
		expect(badStart.status()).toBe(400);

		const badBucket = await request.get("/api/query/custom?start=1700000000&end=1700003600&bucketIds=3000000000");
		expect(badBucket.status()).toBe(400);

		const validNoDuration = await request.get("/api/query/custom?start=1700000000&end=1700003600");
		expect(validNoDuration.status()).toBe(200);
	});
});
