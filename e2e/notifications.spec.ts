import { expect, test } from "./support/fixtures";

// A failed read reaches the user as a toast: `useApi()` hands the failure to
// LS Layerbase, which calls the `layerbase:notify` hook, and
// `app/plugins/notify.ts` turns that into a Nuxt UI toast. Nothing else would
// notice if that hook stopped being listened to — the failure would just be
// silent. The reads are failed in the browser, so the page is reached by a
// client-side navigation (a server-rendered fetch never passes `page.route`).

test.describe("error notifications", () => {
	test("a failed useFetch read shows a toast with the server's message", async ({ page, nav }) => {
		await page.route("**/api/bucket/alldeleted", (route) =>
			route.fulfill({
				status: 503,
				json: { statusCode: 503, statusMessage: "Service Unavailable", message: "The database is busy." },
			}),
		);

		await nav.open("/dashboard");
		await nav.to("Buckets");

		await expect(page.getByText("Couldn't load deleted buckets", { exact: true })).toBeVisible();
		await expect(page.getByText("The database is busy.", { exact: true })).toBeVisible();
	});

	test("a failed loader inside run() shows a toast with its title", async ({ page, nav }) => {
		await page.route("**/api/bucket/all", (route) =>
			route.fulfill({
				status: 500,
				json: { statusCode: 500, statusMessage: "Server Error", message: "Something broke." },
			}),
		);

		await nav.open("/dashboard");
		await nav.to("Entry Query");

		await expect(page.getByText("Couldn't load custom query", { exact: true })).toBeVisible();
		await expect(page.getByText("Something broke.", { exact: true })).toBeVisible();
	});
});
