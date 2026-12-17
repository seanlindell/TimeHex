import { readFile } from "node:fs/promises";
import { accountNow, accountTime, accountToday, uniqueSuffix } from "./support/data";
import { expect, test } from "./support/fixtures";

test.describe("account settings", () => {
	test("the profile is edited and saved, and the change survives a reload", async ({ page, nav }) => {
		const username = `Renamed ${uniqueSuffix()}`;

		await nav.open("/dashboard");
		await nav.to("Settings");
		await expect(page.getByText("Entry Day Ownership")).toBeVisible();

		await page.getByLabel("Username").fill(username);
		await page.getByRole("combobox", { name: "Entry Day Ownership" }).click();
		await page.getByRole("option", { name: "The day the entry starts during" }).click();
		await page.getByRole("button", { name: "Save" }).click();

		// A successful save leaves for the dashboard. The session was re-issued
		// with the new name, which a full page load reads back into the header.
		await page.waitForURL("**/dashboard");
		await nav.open("/settings");
		await expect(page.getByLabel("Username")).toHaveValue(username);
		await nav.openAccountMenu();
		await expect(page.getByText(username)).toBeVisible();
		await page.keyboard.press("Escape");
		await expect(page.getByRole("combobox", { name: "Entry Day Ownership" })).toHaveText("The day the entry starts during");

		// Put the ownership rule back so the account behaves the same for the
		// other tests that share it.
		await page.getByRole("combobox", { name: "Entry Day Ownership" }).click();
		await page.getByRole("option", { name: "The day the entry ends during" }).click();
		await page.getByRole("button", { name: "Save" }).click();
		await page.waitForURL("**/dashboard");
	});

	// The cookie's lifetime is not session data: a save that rewrote the
	// session without it turned a Remember Me sign-in into a cookie that
	// ended with the browser.
	test("saving settings keeps a Remember Me sign-in's cookie expiry", async ({ playwright, baseURL, extraHTTPHeaders, account }) => {
		const context = await playwright.request.newContext({ baseURL, extraHTTPHeaders });
		try {
			const login = await context.post("/api/auth/login", {
				data: { email: account.email, password: account.password, rememberMe: true },
			});
			expect((await login.json()).Success).toBe(true);
			const sessionExpiry = async () =>
				(await context.storageState()).cookies.find((cookie) => cookie.name === "nuxt-session")?.expires ?? -1;
			const issued = await sessionExpiry();
			expect(issued).toBeGreaterThan(Date.now() / 1000 + 300 * 86400);

			const settings = await (await context.get("/api/user/settings")).json();
			const save = await context.post("/api/user/settings", {
				data: {
					username: settings.Username,
					email: settings.Email,
					timeZoneId: settings.TimezoneId,
					entryFillType: settings.EntryFillType,
					dayCompletionStyle: settings.DayCompletionStyle,
				},
			});
			expect((await save.json()).Success).toBe(true);

			// Rewritten (the profile is re-sealed) with the same expiry, to
			// the second the cookie carries.
			expect(Math.abs((await sessionExpiry()) - issued)).toBeLessThanOrEqual(1);
		} finally {
			await context.dispose();
		}
	});

	// A sign-in replaces the session it finds rather than merging into it. A
	// merge kept the earlier Remember Me lifetime, which the next save then
	// put back on the cookie.
	test("a sign-in without Remember Me over a Remember Me session stays a browser-session cookie", async ({ playwright, baseURL, extraHTTPHeaders, account }) => {
		const context = await playwright.request.newContext({ baseURL, extraHTTPHeaders });
		try {
			const sessionExpiry = async () =>
				(await context.storageState()).cookies.find((cookie) => cookie.name === "nuxt-session")?.expires ?? -1;
			const login = async (rememberMe: boolean) => {
				const response = await context.post("/api/auth/login", {
					data: { email: account.email, password: account.password, rememberMe },
				});
				expect((await response.json()).Success).toBe(true);
			};

			await login(true);
			expect(await sessionExpiry()).toBeGreaterThan(Date.now() / 1000 + 300 * 86400);
			await login(false);
			expect(await sessionExpiry()).toBe(-1);

			const settings = await (await context.get("/api/user/settings")).json();
			const save = await context.post("/api/user/settings", {
				data: {
					username: settings.Username,
					email: settings.Email,
					timeZoneId: settings.TimezoneId,
					entryFillType: settings.EntryFillType,
					dayCompletionStyle: settings.DayCompletionStyle,
				},
			});
			expect((await save.json()).Success).toBe(true);
			expect(await sessionExpiry()).toBe(-1);
		} finally {
			await context.dispose();
		}
	});

	// The email is where password resets go, so changing it asks for the
	// current password. Only the refusal is driven here: a successful change
	// would move the worker's shared account to another address.
	test("changing the email asks for the current password and refuses a wrong one", async ({ page, nav }) => {
		await nav.open("/settings");
		await expect(page.getByText("Entry Day Ownership")).toBeVisible();
		// The settings form's own field, not the Change Password form's (#287).
		const currentPassword = page.locator("form").filter({ has: page.getByLabel("Email", { exact: true }) }).getByLabel("Current Password");
		await expect(currentPassword).toHaveCount(0);

		const email = page.getByLabel("Email", { exact: true });
		const original = await email.inputValue();
		await email.fill(`changed-${uniqueSuffix()}@example.com`);
		await expect(currentPassword).toBeVisible();

		await currentPassword.fill("not-the-password");
		await page.getByRole("button", { name: "Save" }).click();
		await expect(
			page.getByRole("alert").filter({ hasText: "Enter your current password to change your email address" }),
		).toBeVisible();
		await expect(page).toHaveURL(/\/settings/);

		await email.fill(original);
		await expect(currentPassword).toHaveCount(0);

		// Editing it again asks for the password again: the one typed for the
		// abandoned edit is not kept.
		await email.fill(`changed-again-${uniqueSuffix()}@example.com`);
		await expect(currentPassword).toHaveValue("");

		// Changing only the letter case does not ask for the current password
		// and saves cleanly; an invalid address is rejected on the form.
		await email.fill(original.toUpperCase());
		await expect(currentPassword).toHaveCount(0);

		await email.fill("not-an-email");
		await page.getByRole("button", { name: "Save" }).click();
		await expect(page.getByText("Enter a valid email address")).toBeVisible();
		await expect(page).toHaveURL(/\/settings/);
	});

	test("an API key is created, shown once, and deleted after confirmation", async ({ page, nav }) => {
		const name = `Key ${uniqueSuffix()}`;

		await nav.open("/settings");
		await expect(page.getByText("API Access")).toBeVisible();

		const create = page.getByRole("button", { name: "Create", exact: true });
		await expect(create).toBeDisabled();
		await page.getByPlaceholder("e.g. Home Server").fill(name);
		await page.getByRole("combobox", { name: "Permission" }).click();
		await page.getByRole("option", { name: "Full Access" }).click();
		await create.click();

		await expect(page.getByText("Copy your new API key — it will not be shown again:")).toBeVisible();
		// The key's row: its name, its permission, and its Delete button.
		const row = page.getByText(name, { exact: true }).locator("../..");
		await expect(row).toContainText("Full Access");

		await row.getByRole("button", { name: "Delete" }).click();
		const confirm = page.getByRole("dialog", { name: "Delete API Key" });
		await expect(confirm).toContainText(`Are you sure you want to delete '${name}'?`);
		await confirm.getByRole("button", { name: "Yes" }).click();
		await expect(page.getByText(name, { exact: true })).toHaveCount(0);
	});

	test("an instance without an email provider says so instead of offering email features", async ({ page, nav }) => {
		await nav.open("/settings");
		await expect(
			page.getByText("This server has no email provider configured, so your email can't be verified and password reset is unavailable."),
		).toBeVisible();
		await expect(page.getByText("Password reset needs an email provider, which this server doesn't have configured.")).toBeVisible();
		await expect(page.getByRole("button", { name: "Verify Email" })).toHaveCount(0);
		await expect(page.getByRole("button", { name: "Reset Password" })).toHaveCount(0);
	});
	test("the chosen day-completion style reaches every calendar cell", async ({ page, nav, api }) => {
		// A day with an entry gives the calendar a cell with a percentage to draw.
		const bucket = await api.createBucket();
		await api.createGoal({ bucketIds: [bucket.Id], minimumSeconds: 3600 });
		await api.createEntry({ bucketId: bucket.Id, startTime: accountTime(0, 9, 0), endTime: accountTime(0, 10, 0) });

		await nav.open("/dashboard");
		await nav.to("Settings");
		await page.getByRole("combobox", { name: "Day Completion on the Month Report" }).click();
		await page.getByRole("option", { name: "Five blocks" }).click();
		await page.getByRole("button", { name: "Save" }).click();
		await page.waitForURL("**/dashboard");

		await nav.to("Month Report");
		await expect(page.getByText(/Average Goal Completion: \d+\.\d\d%/)).toBeVisible();
		// The blocks are five spans in an aria-hidden row; today's cell link holds one such row.
		const today = page.getByRole("link", { name: accountNow().toFormat("cccc, LLLL d, yyyy") });
		await expect(today.locator('[aria-hidden="true"] > span')).toHaveCount(5);
	});

	test("the account's data downloads as JSON and as a ZIP of CSV files", async ({ page, nav, api }) => {
		const description = `Exported ${uniqueSuffix()}`;
		const bucket = await api.createBucket();
		const tag = await api.createTag();
		await api.createEntry({ bucketId: bucket.Id, startTime: accountTime(1, 9, 0), endTime: accountTime(1, 10, 0), description, tagIds: [tag.Id] });

		await nav.open("/settings");
		await expect(page.getByText("Export Your Data")).toBeVisible();

		const [json] = await Promise.all([
			page.waitForEvent("download"),
			page.getByRole("link", { name: "Download JSON" }).click(),
		]);
		expect(json.suggestedFilename()).toBe(`timehex-export-${accountToday()}.json`);
		const document = JSON.parse(await readFile((await json.path())!, "utf8")) as {
			FormatVersion: number;
			Entries: { BucketId: number; Description: string | null; TagIds: number[] }[];
		};
		expect(document.FormatVersion).toBe(1);
		expect(document.Entries).toContainEqual(
			expect.objectContaining({ BucketId: bucket.Id, Description: description, TagIds: [tag.Id] }),
		);

		const [csv] = await Promise.all([
			page.waitForEvent("download"),
			page.getByRole("link", { name: "Download CSV" }).click(),
		]);
		expect(csv.suggestedFilename()).toBe(`timehex-export-${accountToday()}.zip`);
		const archive = await readFile((await csv.path())!);
		// "PK\x03\x04": what every ZIP archive starts with.
		expect([...archive.subarray(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04]);
	});
});
