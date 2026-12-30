import AxeBuilder from "@axe-core/playwright";
import { accountNow, accountTime, accountToday, uniqueSuffix } from "./support/data";
import { expect, test, type Page } from "./support/fixtures";

/**
 * The accessibility baseline (#168): every representative page passes an axe
 * scan at WCAG 2.2 AA plus axe's best-practice rules, and the main workflows
 * work from the keyboard alone.
 *
 * Accepted exceptions, each with its reason here and in the Accessibility
 * section of CLAUDE.md:
 * - Reka UI's hidden native inputs (`input[data-hidden]`) are not scanned.
 *   Every named Nuxt UI control inside a form renders one so a native submit
 *   would carry its value; it is clipped off screen with `tabindex="-1"`,
 *   but Reka does not mark it `aria-hidden`, so axe reports it unlabelled.
 *   The visible control it shadows carries the label. Upstream: reka-ui
 *   `VisuallyHiddenInput`, feature "fully-hidden".
 */
const DISABLED_RULES: string[] = [];

const EXCLUDED = [
	/** Reka UI's hidden native form inputs; see the header. */
	"input[data-hidden]",
];

const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

/**
 * Runs axe on the current page (or on one part of it) and fails with one
 * readable line per violation. Waits for the finite animations to end first:
 * a dialog fading in reports its half-faded colours.
 */
async function expectNoViolations(page: Page, where: string, within?: string): Promise<void> {
	// Several pages render nothing until their data arrives; scanning that
	// blank moment reports a missing h1 on a slow runner. Every page has one.
	await page.locator("h1").first().waitFor({ state: "attached" });
	await page.evaluate(() =>
		Promise.all(
			document
				.getAnimations()
				.filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
				// A cancelled animation rejects `finished`; that is as settled as done.
				.map((animation) => animation.finished.catch(() => undefined)),
		),
	);
	const builder = new AxeBuilder({ page }).withTags(TAGS).disableRules(DISABLED_RULES);
	if (within != null) builder.include(within);
	for (const selector of EXCLUDED) builder.exclude(selector);
	const results = await builder.analyze();
	const report = results.violations.map(
		(violation) =>
			`${violation.id} (${violation.impact}): ${violation.help}\n` +
			violation.nodes.map((node) => `    ${node.target.join(" ")}\n      ${node.failureSummary?.split("\n").join("\n      ")}`).join("\n"),
	);
	expect(report, `axe violations on ${where}`).toEqual([]);
}

test.describe("signed out", () => {
	test.use({ storageState: { cookies: [], origins: [] } });

	test("the login and signup screens scan clean and submit from the keyboard @mobile", async ({ page, nav, account }) => {
		await nav.open("/login");
		await expectNoViolations(page, "/login");

		// Labels, not placeholders, name the fields; Enter in a field submits.
		await page.getByLabel("Email").fill(account.email);
		await page.getByLabel("Password", { exact: true }).fill("not the password");
		await page.keyboard.press("Enter");
		const alert = page.getByRole("alert");
		await expect(alert).toContainText("Invalid credentials");
		await expectNoViolations(page, "/login with an error");

		await nav.open("/signup");
		await expectNoViolations(page, "/signup");
		await expect(page.getByLabel("Name")).toHaveAttribute("autocomplete", "name");
		await expect(page.getByLabel("Password", { exact: true })).toHaveAttribute("autocomplete", "new-password");

		await nav.open("/forgotpassword");
		await expectNoViolations(page, "/forgotpassword");
	});

	test("the email-change link pages scan clean before and after their button @mobile", async ({ page, nav }) => {
		for (const { path, button } of [
			{ path: "/confirmemailchange?token=not-a-real-token", button: "Confirm Email Change" },
			{ path: "/cancelemailchange?token=not-a-real-token", button: "Cancel Email Change" },
		]) {
			await nav.open(path);
			await expectNoViolations(page, path);
			await page.getByRole("button", { name: button }).click();
			await expect(page.getByRole("alert")).toBeVisible();
			await expectNoViolations(page, `${path} after its button`);
		}
	});

	test("an email link that worked says so in a colour that reads @mobile", async ({ page, nav }) => {
		await page.route("**/api/email/completeVerification*", (route) => route.fulfill({ json: { Success: true, Message: "", ResponseObject: null } }));
		await nav.open("/verifyemail?token=00000000-0000-4000-8000-000000000000");
		await expect(page.getByText("Your email has been verified.")).toBeVisible();
		await expectNoViolations(page, "/verifyemail after it worked");
	});

	test("the API documentation scans clean @mobile", async ({ page, nav }) => {
		await nav.open("/apidocumentation");
		await expect(page.getByRole("heading", { level: 1, name: "TimeHex API Documentation" })).toBeVisible();
		await expect(page.getByRole("heading", { level: 2, name: "Buckets" })).toBeVisible();
		await expectNoViolations(page, "/apidocumentation");
	});

	test("the landing and pricing pages scan clean in light and dark mode @mobile", async ({ page, nav }) => {
		for (const path of ["/", "/pricing"]) {
			await page.emulateMedia({ colorScheme: "light" });
			await nav.open(path);
			await expectNoViolations(page, path);
			await page.emulateMedia({ colorScheme: "dark" });
			await expect(page.locator("html")).toHaveClass(/dark/);
			await expectNoViolations(page, `${path} in dark mode`);
		}
	});

	test("the home page without the marketing pages scans clean @mobile", async ({ page, nav }) => {
		await nav.openWithoutMarketingPages("/");
		await expect(page.getByRole("main").getByRole("link", { name: "Log in" })).toBeVisible();
		await expectNoViolations(page, "/ with the marketing pages off");
	});

	test("the legal pages scan clean in light and dark mode @mobile", async ({ page, nav }) => {
		for (const path of ["/terms", "/privacy", "/refund", "/contact", "/terms?app=1", "/privacy?app=1"]) {
			await nav.open(path);
			await expectNoViolations(page, path);
		}

		await page.emulateMedia({ colorScheme: "dark" });
		await expect(page.locator("html")).toHaveClass(/dark/);
		await expectNoViolations(page, "/privacy?app=1 in dark mode");
		await nav.open("/contact");
		await expectNoViolations(page, "/contact in dark mode");
		await nav.open("/privacy");
		await expectNoViolations(page, "/privacy in dark mode");
	});

	test("the browser extension's sign-in prompt scans clean @mobile", async ({ page, nav }) => {
		await nav.open(`/connect?challenge=${"c".repeat(43)}&state=${"s".repeat(16)}&client=TimeHex%20extension`);
		await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
		await expectNoViolations(page, "/connect signed out");
	});

	test("the 404 error page has a main landmark and scans clean in light and dark mode @mobile", async ({ page }) => {
		const response = await page.goto("/no-such-page-accessibility");
		expect(response?.status()).toBe(404);
		await expect(page.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible();
		await expectNoViolations(page, "the 404 page");

		await page.emulateMedia({ colorScheme: "dark" });
		await expect(page.locator("html")).toHaveClass(/dark/);
		await expectNoViolations(page, "the 404 page in dark mode");
	});
});

test.describe("signed in", () => {
	test("the quick entry dialog scans clean @mobile", async ({ page, nav, api }) => {
		const bucket = await api.createBucket();
		await nav.open("/dashboard");
		await page.getByRole("button", { name: "Quick entry", exact: true }).click();
		const dialog = page.getByRole("dialog", { name: "Quick entry" });
		await expect(dialog).toHaveAttribute("aria-describedby", /.+/);
		const command = dialog.getByRole("combobox", { name: "Command" });
		await expect(command).toBeEnabled();
		await command.fill(bucket.Code);
		await expectNoViolations(page, "quick entry", '[role="dialog"]');
		await command.fill(`${bucket.Code} #UNKNOWN`);
		await expect(dialog.getByRole("alert")).toBeVisible();
		await expectNoViolations(page, "quick entry error", '[role="dialog"]');
		await page.keyboard.press("Escape");
	});

	test("the browser extension's approval and hand-over pages scan clean @mobile", async ({ page, nav }) => {
		await nav.open(`/connect?challenge=${"c".repeat(43)}&state=${"s".repeat(16)}&client=TimeHex%20extension`);
		await expect(page.getByRole("button", { name: "Connect" })).toBeVisible();
		await expectNoViolations(page, "/connect");
		// No approval is spent: the hand-over page only reads its fragment.
		await nav.open(`/connect/done#code=${"k".repeat(43)}&state=${"s".repeat(16)}`);
		await page.getByRole("button", { name: "The extension didn't sign in?" }).click();
		await expect(page.getByRole("textbox", { name: "Sign-in code" })).toBeVisible();
		await expectNoViolations(page, "/connect/done");
	});

	// Three tests rather than one: thirteen scans in a single body took 27 to
	// 30 s on the CI runner, which is the whole test timeout (#206).
	test("the dashboard, its menu and the add-widget dialog scan clean @mobile", async ({ page, nav, api, isMobile }) => {
		const suffix = uniqueSuffix();
		const bucket = await api.createBucket({ name: `Bucket ${suffix}` });
		await api.createGoal({ bucketIds: [bucket.Id], minimumSeconds: 3600, name: `Goal ${suffix}` });

		await nav.open("/dashboard");
		await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();
		await expect(page.locator("html")).toHaveAttribute("lang", "en");
		await expectNoViolations(page, "/dashboard");

		// A "Main" navigation landmark at both widths: the sidebar above `md`,
		// the tab bar below it, whose last tab opens the rest of the pages.
		await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
		await nav.openAccountMenu();
		await expectNoViolations(page, "the account menu");
		await page.keyboard.press("Escape");
		await expect(page.getByRole("button", { name: "Logout" })).toBeHidden();
		if (isMobile) {
			await page.getByRole("button", { name: "Menu", exact: true }).click();
			const menu = page.getByRole("dialog", { name: "Menu" });
			await expect(menu.getByRole("link")).toHaveText(["Buckets", "Goals", "Tags", "Entry Query", "Settings"]);
			await expectNoViolations(page, "the tab bar's menu");
			await page.keyboard.press("Escape");
			await expect(menu).toBeHidden();
		}

		// The add-widget dialog has a name and a description.
		await page.getByRole("button", { name: "Customize" }).click();
		await page.getByRole("button", { name: "Add widget" }).click();
		const picker = page.getByRole("dialog", { name: "Add a widget" });
		await expect(picker).toHaveAttribute("aria-describedby", /.+/);
		await expectNoViolations(page, "the add-widget dialog", '[role="dialog"]');
		await picker.getByRole("button", { name: "Goal Progress" }).click();
		await expect(page.getByRole("heading", { level: 2, name: "Goal Progress" })).toBeVisible();
		await page.getByRole("button", { name: "Done" }).click();
		await expectNoViolations(page, "/dashboard with a widget");

		// Dark mode swaps every semantic shade. A fresh account follows the
		// system scheme, so the browser's media query switches it: no toggle
		// button whose label changes under the click.
		await page.emulateMedia({ colorScheme: "dark" });
		await expect(page.locator("html")).toHaveClass(/dark/);
		await expectNoViolations(page, "/dashboard in dark mode");
		await page.emulateMedia({ colorScheme: "light" });
		await expect(page.locator("html")).not.toHaveClass(/dark/);
	});

	test("the dashboard edit mode and widget settings dialogs scan clean @mobile", async ({ page, nav, api }) => {
		const previousWidgets = await api.getWidgets();
		await api.setWidgets([{ widgetType: "hourly-heatmap" }, { widgetType: "goal-completion-today" }]);

		try {
			await nav.open("/dashboard");
			await page.getByRole("button", { name: "Customize" }).click();
			await expect(page.getByRole("button", { name: "Done" })).toBeVisible();

			// Edit-mode buttons carry widget-specific labels rather than generic duplicates (DASH-4).
			await expect(page.getByRole("button", { name: "Hourly Heatmap settings" })).toBeVisible();
			await expect(page.getByRole("button", { name: "Drag Hourly Heatmap to reorder" })).toBeVisible();
			await expect(page.getByRole("button", { name: "Remove Hourly Heatmap widget" })).toBeVisible();
			await expect(page.getByRole("button", { name: "Goal Completion Today settings" })).toBeVisible();

			await expectNoViolations(page, "/dashboard in edit mode", "main");

			await page.getByRole("button", { name: "Hourly Heatmap settings" }).click();
			const heatmapDialog = page.getByRole("dialog", { name: "Hourly Heatmap settings" });
			await expect(heatmapDialog).toBeVisible();
			await expect(heatmapDialog.getByRole("combobox", { name: "Start" })).toBeVisible();
			await expect(heatmapDialog.getByRole("combobox", { name: "End" })).toBeVisible();
			await expectNoViolations(page, "Hourly Heatmap settings dialog", '[role="dialog"]');

			// Switch Start to Specific date so the fixed date input is scanned too.
			await heatmapDialog.getByRole("combobox", { name: "Start" }).click();
			await page.getByRole("option", { name: "Specific date" }).click();
			await expect(heatmapDialog.getByLabel("Start date")).toBeVisible();
			await expectNoViolations(page, "Hourly Heatmap settings dialog with specific date", '[role="dialog"]');
			await page.keyboard.press("Escape");
			await expect(heatmapDialog).toBeHidden();

			await page.getByRole("button", { name: "Goal Completion Today settings" }).click();
			const completionDialog = page.getByRole("dialog", { name: "Goal Completion Today settings" });
			await expect(completionDialog).toBeVisible();
			await expectNoViolations(page, "Goal Completion Today settings dialog", '[role="dialog"]');
			await page.keyboard.press("Escape");
			await expect(completionDialog).toBeHidden();
		} finally {
			await api.setWidgets(previousWidgets);
		}
	});

	test("the timer dialogs with tags scan clean @mobile", async ({ page, nav, api }) => {
		const bucket = await api.createBucket({ name: `TimerDlg ${uniqueSuffix()}` });
		const tag = await api.createTag({ name: `TimerTag ${uniqueSuffix()}` });

		await nav.open("/dashboard");
		await page.getByRole("button", { name: "Start", exact: true }).click();
		const startDialog = page.getByRole("dialog", { name: "Start tracking" });
		await expect(startDialog).toBeVisible();
		await expect(startDialog.getByRole("textbox", { name: "Description" })).toBeVisible();
		await expect(startDialog.getByRole("combobox", { name: "Tags" })).toBeVisible();
		await expect(startDialog.getByRole("textbox", { name: "Search buckets" })).toBeVisible();
		await expectNoViolations(page, "Start tracking dialog with tags", '[role="dialog"]');

		await page.emulateMedia({ colorScheme: "dark" });
		await expect(page.locator("html")).toHaveClass(/dark/);
		await expectNoViolations(page, "Start tracking dialog with tags in dark mode", '[role="dialog"]');
		await page.emulateMedia({ colorScheme: "light" });
		await expect(page.locator("html")).not.toHaveClass(/dark/);
		await page.keyboard.press("Escape");
		await expect(startDialog).toBeHidden();

		await api.startFlow({ bucketId: bucket.Id, startTime: Math.floor(Date.now() / 1000) - 600, description: "Adjust scan", tagIds: [tag.Id] });
		try {
			await nav.open("/dashboard");
			await page.locator("header").getByRole("button", { name: "More timer actions" }).click();
			await page.getByRole("menuitem", { name: "Adjust timer…" }).click();
			const adjustDialog = page.getByRole("dialog", { name: "Adjust timer" });
			await expect(adjustDialog).toBeVisible();
			await expectNoViolations(page, "Adjust timer dialog with tags", '[role="dialog"]');
			await page.keyboard.press("Escape");
			await expect(adjustDialog).toBeHidden();
		} finally {
			await api.discardFlow(bucket.Id);
		}
	});

	test("the timer scans clean, idle, running and hovered @mobile", async ({ page, nav, api }) => {
		const suffix = uniqueSuffix();
		const bucket = await api.createBucket({ name: `Bucket ${suffix}` });

		await nav.open("/dashboard");

		// axe reads computed styles, so a hovered button is scanned in its hover
		// colours: Nuxt UI paints a solid button at 75% of its shade while hovered.
		await page.getByRole("button", { name: "Start" }).hover();
		await expectNoViolations(page, "a hovered primary button", "header");

		// A running timer puts every timer control in the header.
		await page.getByRole("button", { name: "Start" }).click();
		await page.getByPlaceholder("Search Buckets").fill(bucket.Code);
		await page.keyboard.press("Enter");
		await expect(page.getByRole("button", { name: "Stop timer" })).toBeVisible();
		await expectNoViolations(page, "the running timer");
		await page.getByRole("button", { name: "Stop timer" }).hover();
		await expectNoViolations(page, "a hovered error button", "header");
		await page.getByRole("button", { name: "Stop timer" }).click();
		await expect(page.getByText("Nothing running")).toBeVisible();
	});

    test("Toggl import upload and mapping forms scan clean @mobile", async ({ page, nav }) => {
        await nav.open('/import-toggl');
        await expect(page.getByRole('heading', { name: 'Import from Toggl' })).toBeVisible();
        await expectNoViolations(page, '/import-toggl upload');
        await page.getByLabel('Toggl CSV file').setInputFiles({ name: 'toggl.csv', mimeType: 'text/csv', buffer: Buffer.from('Project,Start date,Start time,End date,End time,Tags\nAccessibility import,2024-01-01,09:00,2024-01-01,10:00,focus') });
        await page.getByRole('button', { name: 'Upload and map' }).click();
        await expect(page.getByRole('heading', { name: 'Map projects and tags' })).toBeVisible();
        await expect(page.getByRole('alert')).toHaveCount(0);
        await expectNoViolations(page, '/import-toggl mapping');
    });

	test("the catalog and the settings scan clean @mobile", async ({ page, nav, api }) => {
		const suffix = uniqueSuffix();
		const bucket = await api.createBucket({ name: `Bucket ${suffix}` });
		await api.createTag({ name: `Tag ${suffix}` });
		await api.createGoal({ bucketIds: [bucket.Id], minimumSeconds: 3600, name: `Goal ${suffix}` });

		// Each scan waits for its own page's heading. Straight after the click
		// the page before is still on screen, and a scan that starts there reads
		// the sidebar link halfway through its colour transition.
		await nav.open("/dashboard");
		await nav.to("Buckets");
		await expect(page.getByRole("link", { name: `Edit bucket ${bucket.Code} Bucket ${suffix}` })).toBeVisible();
		await expectNoViolations(page, "/buckets");
		await nav.to("Goals");
		await expect(page.getByRole("heading", { level: 1, name: "Goals" })).toBeAttached();
		await expectNoViolations(page, "/goals");
		await nav.to("Tags");
		await expect(page.getByRole("heading", { level: 1, name: "Tags" })).toBeAttached();
		await expectNoViolations(page, "/tags");
		await nav.to("Settings");
		await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeAttached();
		await expectNoViolations(page, "/settings");

		await page.emulateMedia({ colorScheme: "dark" });
		await expect(page.locator("html")).toHaveClass(/dark/);
		await expectNoViolations(page, "/settings in dark mode");
		await page.emulateMedia({ colorScheme: "light" });
		await expect(page.locator("html")).not.toHaveClass(/dark/);
	});

	test("the reports and the entry query scan clean, and their panels toggle from the keyboard @mobile", async ({ page, nav, api }) => {
		const suffix = uniqueSuffix();
		const bucket = await api.createBucket({ name: `Bucket ${suffix}` });
		await api.createGoal({ bucketIds: [bucket.Id], minimumSeconds: 3600, name: `Goal ${suffix}` });
		await api.createEntry({ bucketId: bucket.Id, startTime: accountTime(0, 9, 0), endTime: accountTime(0, 10, 30), description: `Morning ${suffix}` });
		// Yesterday has time in a bucket outside the goal, so it scores 0%: the red
		// end of the percentage gradient, the hardest one for the text to read on.
		const other = await api.createBucket({ name: `Other ${suffix}` });
		await api.createEntry({ bucketId: other.Id, startTime: accountTime(1, 9, 0), endTime: accountTime(1, 10, 0), description: `Elsewhere ${suffix}` });

		await nav.open("/dashboard");
		await nav.to("Day Summary");
		await expect(page.getByText(`Morning ${suffix}`)).toBeVisible();
		await expectNoViolations(page, `/day/${accountToday()}`);

		await page.getByRole("button", { name: `Split entry ${bucket.Code} Morning ${suffix}` }).click();
		const splitDialog = page.getByRole("dialog", { name: "Split entry" });
		await expect(splitDialog).toBeVisible();
		await expectNoViolations(page, "the Split entry dialog", '[role="dialog"]');
		await page.keyboard.press("Escape");
		await expect(splitDialog).toBeHidden();

		await nav.to("Month Report");
		// Every calendar cell is named by its full date at any width, before its data arrives.
		await expect(page.getByRole("link", { name: accountNow().toFormat("cccc, LLLL d, yyyy") })).toBeAttached();
		await expect(page.getByText(`Bucket ${suffix}`).first()).toBeVisible();
		const heatmap = page.getByRole("button", { name: "Hourly Activity Heatmap" });
		await expect(heatmap).toHaveAttribute("aria-expanded", /true|false/);
		const wasOpen = (await heatmap.getAttribute("aria-expanded")) === "true";
		await heatmap.focus();
		await page.keyboard.press("Space");
		await expect(heatmap).toHaveAttribute("aria-expanded", String(!wasOpen));
		await page.keyboard.press("Enter");
		await expect(heatmap).toHaveAttribute("aria-expanded", String(wasOpen));

		// Scan with the heatmap open and populated: its cells are the smallest
		// focusable controls in the app, and the target-size rule only sees them
		// when they are rendered. Opened from the keyboard: on CI's slow mobile
		// emulation a pointer click here was intercepted by the tall calendar
		// above while the page was still settling.
		if (!wasOpen) {
			await heatmap.focus();
			await page.keyboard.press("Enter");
		}
		await expect(heatmap).toHaveAttribute("aria-expanded", "true");
		await expect(page.getByRole("button", { name: new RegExp(`: Bucket ${suffix}$`) }).first()).toBeVisible();
		await expectNoViolations(page, "/monthreport with the heatmap open");

		await nav.to("Entry Query");
		await page.getByRole("button", { name: "Query" }).click();
		await expect(page.getByText("Query Results")).toBeVisible();
		const entries = page.getByRole("button", { name: "All Entries in Query" });
		await entries.click();
		await expect(page.getByRole("link", { name: new RegExp(`Morning ${suffix}`) })).toBeVisible();
		await expectNoViolations(page, "/entryquery");
	});

	test("the catalog cards and the calendar are links a keyboard can follow", async ({ page, nav, api }) => {
		const suffix = uniqueSuffix();
		const bucket = await api.createBucket({ name: `Bucket ${suffix}` });

		await nav.open("/dashboard");
		await nav.to("Buckets");
		const card = page.getByRole("link", { name: `Edit bucket ${bucket.Code} Bucket ${suffix}` });
		await card.focus();
		await page.keyboard.press("Enter");
		await expect(page.getByRole("heading", { level: 1, name: "Edit Bucket" })).toBeVisible();
		await expectNoViolations(page, "the bucket form");

		// The goal and entry forms hold the checkbox, radio, select and number controls.
		await nav.open("/goals");
		await page.getByRole("link", { name: "Create goal" }).click();
		await expect(page.getByRole("heading", { level: 1, name: "Create Goal" })).toBeVisible();
		await expectNoViolations(page, "the goal form");
		await nav.open("/entryquery");
		await page.getByRole("button", { name: "Create Manual Entry" }).click();
		await expect(page.getByRole("heading", { level: 1, name: "Create Entry" })).toBeVisible();
		await expectNoViolations(page, "the entry form");

		// Each calendar cell is one link whose hidden text is the full date.
		await nav.open("/monthreport");
		await expect(page.getByRole("button", { name: "Goal Completion Calendar" })).toBeVisible();
		const today = page.getByRole("link", { name: accountNow().toFormat("cccc, LLLL d, yyyy") });
		await today.focus();
		await page.keyboard.press("Enter");
		await page.waitForURL(`**/day/${accountToday()}`);
	});
});
