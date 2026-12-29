import { readFile } from "node:fs/promises";
import type { DateTime } from "luxon";
import { accountNow, accountTime, accountToday, uniqueSuffix } from "./support/data";
import { expect, test } from "./support/fixtures";

test.describe("account settings", () => {
	test("the profile is edited and saved, and the change survives a reload", async ({ page, nav }) => {
		const username = `Renamed ${uniqueSuffix()}`;

		await nav.open("/dashboard");
		await nav.to("Settings");
		await expect(page.getByText("Entry Day Ownership")).toBeVisible();

		await expect(page.getByRole("link", { name: "Review and save" })).toHaveCount(0);
		await page.getByLabel("Username").fill(username);
		const unsaved = page.getByText("You have unsaved changes.");
		await expect(unsaved).not.toBeInViewport();
		await page.getByRole("link", { name: "Review and save" }).click();
		await expect(unsaved).toBeInViewport();
		await page.getByRole("combobox", { name: "Entry Day Ownership" }).click();
		await page.getByRole("option", { name: "The day the entry starts during" }).click();
		await page.getByRole("button", { name: "Save" }).click();

		// A successful save leaves for the dashboard and refreshes the client
		// session so the header account menu shows the new name immediately
		// without a full reload (USE-10).
		await page.waitForURL("**/dashboard");
		await nav.openAccountMenu();
		await expect(page.getByText(username)).toBeVisible();
		await page.keyboard.press("Escape");

		await nav.open("/settings");
		await expect(page.getByLabel("Username")).toHaveValue(username);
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
			page.getByRole("alert").filter({ hasText: "Current password is incorrect" }),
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
		await expect(page.getByRole("heading", { name: "API Access" })).toBeVisible();

		const create = page.getByRole("button", { name: "Create", exact: true });
		await expect(create).toBeDisabled();
		// Whitespace-only API key names stay disabled (USE-15).
		await page.getByPlaceholder("e.g. Home Server").fill("   ");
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
		await confirm.getByRole("button", { name: "Delete" }).click();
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
		// A day with an entry gives the calendar a cell with a percentage to
		// draw. Today's score stays out of the month's average until the day
		// closes (#290), and on the 1st this month has no closed day, so the
		// previous month's last day gives that month an average to draw.
		const bucket = await api.createBucket();
		await api.createGoal({ bucketIds: [bucket.Id], minimumSeconds: 3600 });
		await api.createEntry({ bucketId: bucket.Id, startTime: accountTime(0, 9, 0), endTime: accountTime(0, 10, 0) });
		const lastMonthEnd = accountNow().startOf("month").minus({ days: 1 }).set({ hour: 9 });
		await api.createEntry({ bucketId: bucket.Id, startTime: lastMonthEnd.toSeconds(), endTime: lastMonthEnd.plus({ hours: 1 }).toSeconds() });

		await nav.open("/dashboard");
		await nav.to("Settings");
		await page.getByRole("combobox", { name: "Day Completion on the Month Report" }).click();
		await page.getByRole("option", { name: "Five blocks" }).click();
		await page.getByRole("button", { name: "Save" }).click();
		await page.waitForURL("**/dashboard");

		// The blocks are five spans in an aria-hidden row; a day's cell link,
		// and the average line, each hold one such row.
		const blocks = '[aria-hidden="true"] > span';
		const cell = (day: DateTime) => page.getByRole("link", { name: day.toFormat("cccc, LLLL d, yyyy") });

		await nav.to("Month Report");
		await expect(page.getByRole("heading", { level: 2, name: accountNow().toFormat("LLLL yyyy") })).toBeVisible();
		await expect(cell(accountNow()).locator(blocks)).toHaveCount(5);

		await page.getByRole("button", { name: "Previous month" }).click();
		await expect(page.getByRole("heading", { level: 2, name: lastMonthEnd.toFormat("LLLL yyyy") })).toBeVisible();
		await expect(cell(lastMonthEnd).locator(blocks)).toHaveCount(5);
		await expect(page.getByText(/Average Goal Completion: \d+\.\d\d%/).locator(blocks)).toHaveCount(5);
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

	test("ACC-3: Verify Email shows feedback when the mail is not sent or rate-limited", async ({ page, nav }) => {
		await page.route("**/api/auth/providers", (route) =>
			route.fulfill({ json: { Google: false, Apple: false, Email: true, Turnstile: false } }),
		);
		await page.route("**/api/email/startVerification", (route) =>
			route.fulfill({
				json: {
					Success: false,
					Message: "Error sending verification email",
					ResponseObject: "Something went wrong sending the email. Please try again.",
				},
			}),
		);

		await nav.open("/dashboard");
		await nav.to("Settings");
		await page.getByRole("button", { name: "Verify Email" }).click();

		await expect(
			page.getByRole("alert").filter({ hasText: "Something went wrong sending the email. Please try again." }),
		).toBeVisible();
	});

	test("ACC-7 & ACC-14: validates username length and marks email and delete-account password for autofill", async ({ page, nav }) => {
		await nav.open("/dashboard");
		await nav.to("Settings");

		// ACC-14: email and delete-account password autofill attributes + real <form> with Enter-to-submit.
		const emailInput = page.getByLabel("Email", { exact: true });
		await expect(emailInput).toHaveAttribute("type", "email");
		await expect(emailInput).toHaveAttribute("autocomplete", "email");

		const deletePassword = page.getByLabel("Confirm your password");
		await expect(deletePassword).toHaveAttribute("autocomplete", "current-password");
		await expect(deletePassword.locator("xpath=ancestor::form")).toHaveCount(1);

		await deletePassword.fill("some-password");
		await deletePassword.press("Enter");
		const deleteDialog = page.getByRole("dialog", { name: "Delete Account" });
		await expect(deleteDialog).toBeVisible();
		await deleteDialog.getByRole("button", { name: "Cancel" }).click();
		await expect(deleteDialog).toBeHidden();

		// ACC-7: blank and >255-character usernames are rejected on the form.
		const usernameInput = page.getByLabel("Username");
		await usernameInput.fill("   ");
		await page.getByRole("button", { name: "Save" }).click();
		await expect(page.getByText("Username must contain 1–255 characters")).toBeVisible();
		await expect(page).toHaveURL(/\/settings/);

		await usernameInput.fill("A".repeat(256));
		await page.getByRole("button", { name: "Save" }).click();
		await expect(page.getByText("Username must contain 1–255 characters")).toBeVisible();
		await expect(page).toHaveURL(/\/settings/);
	});
});
