import AxeBuilder from "@axe-core/playwright";
import type { IActionResult } from "../shared/types/view/interfaces/IActionResult";
import { accountNow, accountTime, accountToday, uniqueCode, uniqueSuffix } from "./support/data";
import { expect, test, type Page } from "./support/fixtures";

/**
 * Regression suite for issue #293 (mobile web and accessibility gaps).
 *
 * Covers MOB-1..MOB-3, MOB-5..MOB-7, MOB-9..MOB-11, MOB-13..MOB-14, FE-10,
 * FE-11, and USE-13. (MOB-4 was withdrawn; MOB-8 is covered by landing.spec.ts;
 * MOB-12 is covered by accessibility.spec.ts and security-headers.spec.ts;
 * DASH-4 edit-mode and widget-settings axe scans live in accessibility.spec.ts.)
 */

const PHONE_320 = { viewport: { width: 320, height: 640 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 };
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

function horizontalOverflow(page: Page): Promise<number> {
	return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

async function axeRuleViolations(page: Page, rules: string[], within?: string): Promise<string[]> {
	await page.evaluate(() =>
		Promise.all(
			document
				.getAnimations()
				.filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
				.map((animation) => animation.finished.catch(() => undefined)),
		),
	);
	let builder = new AxeBuilder({ page })
		.withTags(TAGS)
		.withRules(rules)
		.exclude("input[data-hidden]");
	if (within != null) builder = builder.include(within);
	const results = await builder.analyze();
	return results.violations.map(
		(violation) =>
			`${violation.id} (${violation.impact}): ${violation.help}\n` +
			violation.nodes.map((node) => `    ${node.target.join(" ")}\n      ${node.failureSummary?.split("\n").join("\n      ")}`).join("\n"),
	);
}

test.describe("document titles (MOB-1)", () => {
	test("each signed-in page sets its own document title", async ({ page, nav }) => {
		const titles: Record<string, string> = {};
		await nav.open("/dashboard");
		await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();
		await expect(page).toHaveTitle("Dashboard · TimeHex");
		titles.Dashboard = await page.title();

		const expected: Record<string, RegExp | string> = {
			Buckets: "Buckets · TimeHex",
			Goals: "Goals · TimeHex",
			Tags: "Tags · TimeHex",
			"Entry Query": "Entry Query · TimeHex",
			Settings: "Settings · TimeHex",
			"Month Report": new RegExp(`^Month Report — ${accountNow().toFormat("LLLL yyyy")} · TimeHex$`),
			"Day Summary": /^Day Summary — .+ · TimeHex$/,
		};

		for (const target of ["Buckets", "Goals", "Tags", "Entry Query", "Settings", "Month Report", "Day Summary"] as const) {
			await nav.to(target);
			if (target === "Day Summary") {
				await expect(page).toHaveURL(new RegExp(`/day/${accountToday()}$`));
			} else {
				await expect(page.getByRole("heading", { level: 1, name: target })).toBeAttached();
			}
			await expect(page).toHaveTitle(expected[target]!);
			titles[target] = await page.title();
		}

		expect(new Set(Object.values(titles)).size).toBe(Object.keys(titles).length);

		await nav.open("/bucket");
		await expect(page.getByRole("heading", { level: 1, name: "Create Bucket" })).toBeVisible();
		await expect(page).toHaveTitle("Create Bucket · TimeHex");
	});
});

test.describe("signed-out document titles (MOB-1)", () => {
	test.use({ storageState: { cookies: [], origins: [] } });

	test("signed-out pages set distinct titles without doubling the brand", async ({ page, nav }) => {
		await nav.open("/");
		expect(await page.title()).toBe("TimeHex: time tracking built around goals");

		await nav.open("/pricing");
		expect(await page.title()).toBe("Pricing · TimeHex");

		await nav.open("/login");
		expect(await page.title()).toBe("Log in · TimeHex");

		await nav.open("/signup");
		expect(await page.title()).toBe("Sign up · TimeHex");

		await nav.open("/privacy");
		expect(await page.title()).toBe("Privacy Policy · TimeHex");
	});
});

test.describe("keyboard workflows (MOB-2, FE-10, FE-11)", () => {
	test("MOB-2: bucket, tag and goal colors can be chosen from the keyboard", async ({ page, nav }) => {
		const suffix = uniqueSuffix();
		const code = uniqueCode("C");

		await nav.open("/buckets");
		await page.getByRole("link", { name: "Create bucket" }).click();
		await expect(page.getByRole("heading", { level: 1, name: "Create Bucket" })).toBeVisible();

		// Tabbing from Name reaches the hex color input and preset swatches.
		const stops: string[] = [];
		await page.getByLabel("Name", { exact: true }).focus();
		for (let index = 0; index < 10; index++) {
			stops.push(
				await page.evaluate(() => {
					const element = document.activeElement as HTMLElement | null;
					if (element == null) return "";
					return `${element.tagName.toLowerCase()} ${element.getAttribute("aria-label") ?? element.textContent?.trim().slice(0, 30) ?? ""}`;
				}),
			);
			await page.keyboard.press("Tab");
		}
		expect(stops.some((stop) => /^input .*colou?r.*hex/i.test(stop)), `tab stops: ${stops.join(" | ")}`).toBe(true);
		expect(stops.some((stop) => /^button Choose /i.test(stop)), `tab stops: ${stops.join(" | ")}`).toBe(true);

		// Typing a hex color and submitting from the keyboard persists that exact color.
		await page.getByLabel("Name", { exact: true }).fill(`KbColor ${suffix}`);
		await page.getByLabel("Code", { exact: true }).fill(code);
		const hexInput = page.getByLabel("Color (hex)");
		await hexInput.fill("#0ea5e9");
		await hexInput.press("Enter");
		await page.waitForURL("**/buckets");

		await page.getByRole("link", { name: `Edit bucket ${code} KbColor ${suffix}` }).click();
		await expect(page.getByRole("heading", { level: 1, name: "Edit Bucket" })).toBeVisible();
		await expect(page.getByLabel("Color (hex)")).toHaveValue("#0ea5e9");

		// Tag and goal forms expose the same keyboard color controls, and preset swatches update the hex input.
		for (const path of ["/tag", "/goal"]) {
			await nav.open(path);
			await expect(page.getByLabel("Color (hex)")).toBeVisible();
			const emerald = page.getByRole("button", { name: "Choose Emerald (#10b981)" });
			await emerald.focus();
			await page.keyboard.press("Space");
			await expect(page.getByLabel("Color (hex)")).toHaveValue("#10b981");
			await expect(emerald).toHaveAttribute("aria-pressed", "true");
		}
	});

	test("FE-10: day-page goal cards are keyboard links and keep override links unnested", async ({ page, nav, api }) => {
		const bucket = await api.createBucket();
		const goal = await api.createGoal({ bucketIds: [bucket.Id], minimumSeconds: 3600, name: `KbGoal ${uniqueSuffix()}` });
		const date = accountToday();

		// Add an override for today so both the goal link and override link are present.
		const overrideRes = (await (
			await page.request.post("/api/goaloverride/create", {
				data: { timeGoalId: goal.Id, date, minimum: 1800, maximum: null, reason: "Short day" },
			})
		).json()) as IActionResult<string | null>;
		expect(overrideRes.Success).toBe(true);

		await nav.open(`/day/${date}`);
		const goalLink = page.getByRole("link", { name: new RegExp(goal.Name) });
		await expect(goalLink).toBeVisible();

		// The override link must be a sibling, not nested inside the goal link.
		await expect(goalLink.getByRole("link")).toHaveCount(0);
		const overrideLink = page.getByRole("link", { name: "Goal override active" }).first();
		await expect(overrideLink).toBeVisible();

		// Keyboard Enter activates the goal link.
		await goalLink.focus();
		await page.keyboard.press("Enter");
		await expect(page).toHaveURL(new RegExp(`/goal/${goal.Id}$`));

		// And the override link opens the override editor independently.
		await nav.open(`/day/${date}`);
		const overrideOnDay = page.getByRole("link", { name: "Goal override active" }).first();
		await overrideOnDay.focus();
		await page.keyboard.press("Enter");
		await expect(page).toHaveURL(/\/goaloverride\/\d+$/);
	});

	test("FE-11: Start dialog bucket buttons have spaced names, respond to Space, and do not trap Tab", async ({ page, nav, api }) => {
		const bucket = await api.createBucket({ name: `SpaceBucket ${uniqueSuffix()}` });

		await nav.open("/dashboard");
		await page.getByRole("button", { name: "Start", exact: true }).click();
		const dialog = page.getByRole("dialog", { name: "Start tracking" });
		await expect(dialog).toBeVisible();

		// Code and Name are separated by whitespace in the button's accessible name.
		const bucketButton = dialog.getByRole("button", { name: new RegExp(`${bucket.Code} ${bucket.Name}`) });
		await expect(bucketButton).toBeVisible();

		// When search yields zero matches, Tab still leaves the search box instead of being trapped.
		const search = dialog.getByRole("textbox", { name: "Search buckets" });
		await search.fill("no-such-bucket-matches-this-query");
		await expect(dialog.getByRole("button", { name: new RegExp(bucket.Name) })).toHaveCount(0);
		await search.focus();
		await page.keyboard.press("Tab");
		await expect(search).not.toBeFocused();

		// Filtering to the bucket and pressing Space starts the timer.
		await search.fill(bucket.Code);
		await expect(bucketButton).toBeVisible();
		try {
			await bucketButton.focus();
			await page.keyboard.press("Space");
			await expect(dialog).toBeHidden();
			await expect(page.locator("header").getByRole("button", { name: "Stop timer" })).toBeVisible();
		} finally {
			await api.discardFlow(bucket.Id);
		}
	});
});

test.describe("settings headings (MOB-11)", () => {
	test("MOB-11: settings sections and subsections use semantic headings in order", async ({ page, nav }) => {
		await nav.open("/settings");
		await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();

		for (const section of ["Theme", "Authentication", "API Access", "Import Your Data", "Export Your Data", "Delete Account"]) {
			await expect(page.getByRole("heading", { level: 2, name: section, exact: true }), `"${section}" as h2`).toBeVisible();
		}
		for (const subsection of ["Change Password", "Create New Key", "Your Keys"]) {
			await expect(page.getByRole("heading", { level: 3, name: subsection, exact: true }), `"${subsection}" as h3`).toBeVisible();
		}
	});
});

test.describe("at 320 px with touch (MOB-5, MOB-6, MOB-9, MOB-10, MOB-13, MOB-14)", () => {
	test.use(PHONE_320);

	test("MOB-5: settings fits a 320 px screen without sideways scrolling", async ({ page, nav }) => {
		await nav.open("/settings");
		await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
		expect(await horizontalOverflow(page), "px of sideways scroll on /settings").toBe(0);
	});

	test("MOB-6 & MOB-9: entry query fits 320 px and its select placeholders meet text contrast", async ({ page, nav, api }) => {
		const bucket = await api.createBucket({ name: `EqBucket ${uniqueSuffix()}` });
		await api.createTag({ name: `EqTag ${uniqueSuffix()}` });
		await api.createEntry({ bucketId: bucket.Id, startTime: accountTime(0, 9, 0), endTime: accountTime(0, 10, 0), description: "Query fit" });

		await nav.open("/entryquery");
		await expect(page.getByRole("button", { name: "Query" })).toBeVisible();
		expect(await horizontalOverflow(page), "px of sideways scroll on /entryquery before query").toBe(0);

		const tagsPlaceholder = page.locator('[data-slot="placeholder"]').filter({ hasText: "Any tag" });
		await expect(tagsPlaceholder).toBeVisible();
		expect(await axeRuleViolations(page, ["color-contrast"]), "light-mode contrast on /entryquery").toEqual([]);

		await page.emulateMedia({ colorScheme: "dark" });
		await expect(page.locator("html")).toHaveClass(/dark/);
		expect(await axeRuleViolations(page, ["color-contrast"]), "dark-mode contrast on /entryquery").toEqual([]);
		await page.emulateMedia({ colorScheme: "light" });
		await expect(page.locator("html")).not.toHaveClass(/dark/);

		await page.getByRole("button", { name: "Query" }).click();
		await expect(page.getByText("Query Results")).toBeVisible();
		expect(await horizontalOverflow(page), "px of sideways scroll on /entryquery with results").toBe(0);
	});

	test("MOB-10: dashboard customize controls are at least 24 px targets at 320 px", async ({ page, nav, api }) => {
		const previousWidgets = await api.getWidgets();
		await api.setWidgets([{ widgetType: "hourly-heatmap" }]);

		try {
			await nav.open("/dashboard");
			await page.getByRole("button", { name: "Customize" }).click();
			const settingsBtn = page.getByRole("button", { name: "Hourly Heatmap settings" });
			const dragBtn = page.getByRole("button", { name: "Drag Hourly Heatmap to reorder" });
			const removeBtn = page.getByRole("button", { name: "Remove Hourly Heatmap widget" });
			await expect(removeBtn).toBeVisible();

			for (const button of [settingsBtn, dragBtn, removeBtn]) {
				const box = await button.boundingBox();
				expect(box).not.toBeNull();
				expect(box!.width).toBeGreaterThanOrEqual(24);
				expect(box!.height).toBeGreaterThanOrEqual(24);
			}
			expect(await axeRuleViolations(page, ["target-size"], "main"), "target-size in customize mode at 320 px").toEqual([]);
		} finally {
			await api.setWidgets(previousWidgets);
		}
	});

	test("MOB-13: calendar popovers on Day Summary and Goal Override stay inside a 320 px screen", async ({ page, nav }) => {
		await nav.open(`/day/${accountToday()}`);
		await page.getByRole("button", { name: "Calendar" }).click();
		await expect(page.getByRole("application").first()).toBeVisible();
		const dayPopover = await page.locator("[data-reka-popper-content-wrapper]").last().boundingBox();
		expect(dayPopover, "day calendar popover box").not.toBeNull();
		expect(dayPopover!.x, "day popover left edge").toBeGreaterThanOrEqual(0);
		expect(dayPopover!.x + dayPopover!.width, "day popover right edge").toBeLessThanOrEqual(320);

		await nav.open("/goaloverride");
		await expect(page.getByRole("heading", { level: 1, name: "Create Goal Override" })).toBeVisible();
		await page.getByRole("button", { name: /20\d\d|Select a date/ }).click();
		await expect(page.getByRole("application").first()).toBeVisible();
		const overridePopover = await page.locator("[data-reka-popper-content-wrapper]").last().boundingBox();
		expect(overridePopover, "override calendar popover box").not.toBeNull();
		expect(overridePopover!.x, "override popover left edge").toBeGreaterThanOrEqual(0);
		expect(overridePopover!.x + overridePopover!.width, "override popover right edge").toBeLessThanOrEqual(320);
	});

	test("an entry's times stay clear of its Split button in the dashboard widget", async ({ page, nav, api }) => {
		// The narrowest place the entry list appears: the widget's padding inside
		// the dashboard's, with a wide code and two-digit hours.
		const bucket = await api.createBucket({ code: "WORK" });
		const description = `Narrow ${uniqueSuffix()}`;
		await api.createEntry({ bucketId: bucket.Id, startTime: accountTime(0, 10, 0), endTime: accountTime(0, 11, 0), description });

		for (const width of [320, 375]) {
			await page.setViewportSize({ width, height: 640 });
			await nav.open("/dashboard");
			const split = page.getByRole("button", { name: `Split entry WORK ${description}` });
			await expect(split).toBeVisible();
			const end = await page.getByRole("link").filter({ hasText: description }).getByText(/11:00\sAM/).boundingBox();
			const button = await split.boundingBox();
			expect(end!.x + end!.width, `right edge of the times at ${width}px`).toBeLessThanOrEqual(button!.x);
			expect(await horizontalOverflow(page), `px of sideways scroll at ${width}px`).toBe(0);
		}
	});

	test("MOB-14: running timer tag chip button is at least 24 px tall", async ({ page, nav, api }) => {
		const bucket = await api.createBucket();
		const tag = await api.createTag();
		await api.startFlow({ bucketId: bucket.Id, startTime: Math.floor(Date.now() / 1000) - 600, description: "chip", tagIds: [tag.Id] });

		try {
			await nav.open("/dashboard");
			const chip = page.locator("header").getByRole("button", { name: new RegExp(`Edit tags .*${tag.Code}`) });
			await expect(chip).toBeVisible();
			const box = await chip.boundingBox();
			expect(box).not.toBeNull();
			expect(box!.height, "tag chip button height").toBeGreaterThanOrEqual(24);
		} finally {
			await api.discardFlow(bucket.Id);
		}
	});
});

test.describe("at 768 px (MOB-7)", () => {
	test.use({ viewport: { width: 768, height: 1024 }, hasTouch: true });

	test("MOB-7: the goal form fits at 768 px without sideways scrolling", async ({ page, nav, api }) => {
		await api.createBucket();
		await nav.open("/goals");
		await page.getByRole("link", { name: "Create goal" }).click();
		await expect(page.getByRole("heading", { level: 1, name: "Create Goal" })).toBeVisible();
		expect(await horizontalOverflow(page), "px of sideways scroll on /goal at 768 px").toBe(0);
	});
});

test.describe("long unbroken names at 390 px (USE-13)", () => {
	test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

	test("USE-13: long unbroken names and URLs do not cause horizontal overflow", async ({ page, nav, api }) => {
		const longBucketName = `SuperLongUnbrokenBucketNameWithoutSpaces${uniqueSuffix()}1234567890`;
		const longTagName = `SuperLongUnbrokenTagNameWithoutSpaces${uniqueSuffix()}1234567890`;
		const longGoalName = `SuperLongUnbrokenGoalNameWithoutSpaces${uniqueSuffix()}1234567890`;
		const longUrl = `https://example.com/very/long/unbroken/path/segment/${uniqueSuffix()}/0123456789abcdef0123456789abcdef`;

		const bucket = await api.createBucket({ name: longBucketName });
		const tag = await api.createTag({ name: longTagName });
		const goal = await api.createGoal({ bucketIds: [bucket.Id], minimumSeconds: 3600, name: longGoalName });
		const entryId = await api.createEntry({
			bucketId: bucket.Id,
			startTime: accountTime(0, 10, 0),
			endTime: accountTime(0, 11, 0),
			description: longUrl,
			tagIds: [tag.Id],
		});

		try {
			await nav.open("/buckets");
			await expect(page.getByText(longBucketName)).toBeVisible();
			expect(await horizontalOverflow(page), "overflow on /buckets at 390 px").toBe(0);

			await nav.open("/tags");
			await expect(page.getByText(longTagName)).toBeVisible();
			expect(await horizontalOverflow(page), "overflow on /tags at 390 px").toBe(0);

			await nav.open("/goals");
			await expect(page.getByText(longGoalName)).toBeVisible();
			expect(await horizontalOverflow(page), "overflow on /goals at 390 px").toBe(0);

			await nav.open("/monthreport");
			// Once in the summaries, once in the heatmap's legend.
			await expect(page.getByText(longBucketName)).toHaveCount(2);
			expect(await horizontalOverflow(page), "overflow on /monthreport at 390 px").toBe(0);

			await nav.open(`/day/${accountToday()}`);
			await expect(page.getByRole("link", { name: new RegExp(longGoalName) })).toBeVisible();
			expect(await horizontalOverflow(page), "overflow on /day at 390 px").toBe(0);

			await nav.open("/entryquery");
			await page.getByRole("button", { name: "Query" }).click();
			await expect(page.getByText("Query Results")).toBeVisible();
			await page.getByRole("button", { name: "All Entries in Query" }).click();
			await expect(page.getByText(longUrl)).toBeVisible();
			expect(await horizontalOverflow(page), "overflow on /entryquery with long entries at 390 px").toBe(0);
		} finally {
			// Remove the synthetic long test data so later specs on this worker stay unaffected.
			await page.request.post("/api/entry/delete", { data: { id: entryId } });
			await page.request.post("/api/goal/delete", { data: { id: goal.Id } });
			await page.request.post("/api/tag/delete", { data: { id: tag.Id } });
			await page.request.post("/api/bucket/delete", { data: { id: bucket.Id } });
			await page.request.post("/api/bucket/permanentdelete", { data: { id: bucket.Id } });
		}
	});
});
