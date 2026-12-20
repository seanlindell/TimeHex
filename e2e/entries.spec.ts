import { uniqueSuffix } from "./support/data";
import { expect, test } from "./support/fixtures";

test.describe("manual entries and the entry query", () => {
	test("an entry is created by hand, found by a query, and edited from the results", async ({ page, nav, api }) => {
		const bucket = await api.createBucket();
		const description = `Manual ${uniqueSuffix()}`;

		await nav.open("/dashboard");
		await nav.to("Entry Query");
		await page.getByRole("button", { name: "Create Manual Entry" }).click();
		await expect(page.getByRole("heading", { level: 1, name: "Create Entry" })).toBeVisible();

		// The form opens on the last hour, which is all this entry needs.
		await page.getByRole("combobox", { name: "Bucket" }).click();
		await page.getByRole("option", { name: bucket.Name }).click();
		await page.getByLabel("Description").fill(description);
		await page.getByRole("button", { name: "Save" }).click();

		// Saving goes back to the query page; a query on the description finds it.
		// The URL changes before the entry form has unmounted, so wait for the
		// query page's own heading, or the fill lands in the form that is leaving.
		await page.waitForURL("**/entryquery");
		await expect(page.getByRole("heading", { name: "Entry Query" })).toBeVisible();
		await page.getByLabel("Description").fill(description);
		await expect(page.getByLabel("Description")).toHaveValue(description);
		await page.getByRole("button", { name: "Query" }).click();

		await expect(page.getByText("Query Results")).toBeVisible();
		await expect(page.getByText("Total Entries:")).toContainText("1");
		await page.getByRole("heading", { name: "All Entries in Query" }).click();
		const result = page.getByText(description);
		await expect(result).toBeVisible();

		await result.click();
		await expect(page.getByRole("heading", { level: 1, name: "Edit Entry" })).toBeVisible();
		await expect(page.getByLabel("Description")).toHaveValue(description);
		await page.getByLabel("Description").fill(`${description} edited`);
		// A description-only edit leaves the times out, so it cannot put back
		// times another tab changed since the form loaded.
		const editRequest = page.waitForRequest((request) => request.url().endsWith("/api/entry/edit"));
		await page.getByRole("button", { name: "Save" }).click();
		const sent = (await editRequest).postDataJSON() as Record<string, unknown>;
		expect(sent).not.toHaveProperty("startTime");
		expect(sent).not.toHaveProperty("endTime");

		await page.waitForURL("**/entryquery");
		await page.getByLabel("Description").fill(`${description} edited`);
		await page.getByRole("button", { name: "Query" }).click();
		await expect(page.getByText("Total Entries:")).toContainText("1");
		await page.getByRole("heading", { name: "All Entries in Query" }).click();
		await expect(page.getByText(`${description} edited`)).toBeVisible();
	});

	test("a query with no matches says so", async ({ page, nav }) => {
		await nav.open("/entryquery");
		await page.getByLabel("Description").fill(`nothing-${uniqueSuffix()}`);
		await page.getByRole("button", { name: "Query" }).click();

		await expect(page.getByText("Total Entries:")).toContainText("0");
	});
});
