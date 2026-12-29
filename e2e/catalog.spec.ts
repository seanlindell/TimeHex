import { CATALOG_CODE_REQUIREMENT } from "../shared/utils/catalogValidation";
import { uniqueCode, uniqueSuffix } from "./support/data";
import { expect, test, type Page } from "./support/fixtures";

// The catalog forms all finish with `router.back()`, so every test reaches a
// form by clicking through its list page rather than by URL.

const deleteButton = (page: Page) => page.getByRole("button", { name: "Delete", exact: true });

/** Opens the edit form's Delete confirmation, checks its title, and backs out with No. */
async function cancelDelete(page: Page, title: string): Promise<void> {
	await deleteButton(page).click();
	const dialog = page.getByRole("dialog", { name: title });
	await expect(dialog).toBeVisible();
	await dialog.getByRole("button", { name: "No", exact: true }).click();
	await expect(dialog).toHaveCount(0);
}

test.describe("buckets", () => {
	test("a bucket is created from the list and renamed from its card", async ({ page, nav }) => {
		const suffix = uniqueSuffix();
		const code = uniqueCode("B");

		await nav.open("/dashboard");
		await nav.to("Buckets");
		await page.getByRole("link", { name: "Create bucket" }).click();
		await expect(page.getByRole("heading", { level: 1, name: "Create Bucket" })).toBeVisible();
		// Nothing exists to delete until the bucket has been saved.
		await expect(deleteButton(page)).toHaveCount(0);

		await page.getByLabel("Name", { exact: true }).fill(`Bucket ${suffix}`);
		await page.getByLabel("Code", { exact: true }).fill(code);
		await page.getByRole("button", { name: "Random Color" }).click();
		await page.getByRole("button", { name: "Save" }).click();

		await page.waitForURL("**/buckets");
		const card = page.getByText(code, { exact: true });
		await expect(card).toBeVisible();
		await expect(page.getByText(`Bucket ${suffix}`)).toBeVisible();

		await card.click();
		await expect(page.getByRole("heading", { level: 1, name: "Edit Bucket" })).toBeVisible();
		await expect(page.getByLabel("Code", { exact: true })).toHaveValue(code);
		await cancelDelete(page, "Delete Bucket");
		await page.getByLabel("Name", { exact: true }).fill(`Renamed ${suffix}`);
		await page.getByRole("button", { name: "Save" }).click();

		await page.waitForURL("**/buckets");
		await expect(page.getByText(`Renamed ${suffix}`)).toBeVisible();
		await expect(page.getByText(`Bucket ${suffix}`)).toHaveCount(0);
	});

	test("an invalid code is rejected on the form before anything is sent", async ({ page, nav }) => {
		await nav.open("/buckets");
		await page.getByRole("link", { name: "Create bucket" }).click();

		await page.getByLabel("Name", { exact: true }).fill(`Bucket ${uniqueSuffix()}`);
		await page.getByLabel("Code", { exact: true }).fill("no");
		await page.getByRole("button", { name: "Save" }).click();

		// Same rule, same words, as the server would use.
		await expect(page.getByText(CATALOG_CODE_REQUIREMENT)).toBeVisible();
		await expect(page).toHaveURL(/\/bucket$/);
	});
});

test.describe("tags", () => {
	test("a tag is created from the list and renamed from its card", async ({ page, nav }) => {
		const suffix = uniqueSuffix();
		const code = uniqueCode("T");

		await nav.open("/dashboard");
		await nav.to("Tags");
		await page.getByRole("link", { name: "Create tag" }).click();
		await expect(page.getByRole("heading", { level: 1, name: "Create Tag" })).toBeVisible();
		await expect(deleteButton(page)).toHaveCount(0);

		await page.getByLabel("Name", { exact: true }).fill(`Tag ${suffix}`);
		await page.getByLabel("Code", { exact: true }).fill(code);
		await page.getByRole("button", { name: "Random Color" }).click();
		await page.getByRole("button", { name: "Save" }).click();

		await page.waitForURL("**/tags");
		await page.getByText(code, { exact: true }).click();
		await expect(page.getByRole("heading", { level: 1, name: "Edit Tag" })).toBeVisible();
		// The confirmation once said "Delete Bucket" here.
		await cancelDelete(page, "Delete Tag");
		await page.getByLabel("Name", { exact: true }).fill(`Renamed ${suffix}`);
		await page.getByRole("button", { name: "Save" }).click();

		await page.waitForURL("**/tags");
		await expect(page.getByText(`Renamed ${suffix}`)).toBeVisible();
	});
});

test.describe("goals", () => {
	test("a goal is created on a bucket and edited from its card", async ({ page, nav, api }) => {
		const bucket = await api.createBucket();
		const suffix = uniqueSuffix();
		const code = uniqueCode("G");

		await nav.open("/dashboard");
		await nav.to("Goals");
		await page.getByRole("link", { name: "Create goal" }).click();
		await expect(page.getByRole("heading", { level: 1, name: "Create Goal" })).toBeVisible();
		// The create form once offered Delete, which posted an undefined id.
		await expect(deleteButton(page)).toHaveCount(0);

		await page.getByLabel("Goal Name", { exact: true }).fill(`Goal ${suffix}`);
		await page.getByLabel("Code", { exact: true }).fill(code);
		await page.getByRole("button", { name: "Random Color" }).click();
		await page.getByRole("radio", { name: "Goal for all days" }).check();

		await page.getByRole("combobox", { name: "Goal Buckets" }).click();
		await page.getByRole("option", { name: bucket.Name }).click();
		await page.keyboard.press("Escape");
		// The picked bucket is echoed as a chip under the select.
		await expect(page.getByText(bucket.Code, { exact: true })).toBeVisible();

		await page.getByRole("button", { name: "Save" }).click();

		await page.waitForURL("**/goals");
		await page.getByText(code, { exact: true }).click();
		await expect(page.getByRole("heading", { level: 1, name: "Edit Goal" })).toBeVisible();
		await expect(page.getByLabel("Goal Name", { exact: true })).toHaveValue(`Goal ${suffix}`);
		await cancelDelete(page, "Delete Goal");
		await page.getByLabel("Goal Name", { exact: true }).fill(`Renamed ${suffix}`);
		await page.getByRole("checkbox", { name: "Favorite" }).check();
		await page.getByRole("button", { name: "Save" }).click();

		await page.waitForURL("**/goals");
		await expect(page.getByText(`Renamed ${suffix}`)).toBeVisible();
	});

	test("a goal's card names today's target", async ({ page, nav, api }) => {
		const bucket = await api.createBucket();
		const goal = await api.createGoal({ bucketIds: [bucket.Id], minimumSeconds: 5400 });
		await nav.open("/goals");
		await expect(page.getByRole("link", { name: `Edit goal ${goal.Code} ${goal.Name} Today: at least 1h 30m` })).toBeVisible();
	});
});
