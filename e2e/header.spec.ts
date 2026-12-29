import AxeBuilder from "@axe-core/playwright";
import { accountToday, uniqueSuffix } from "./support/data";
import { expect, test, type Page } from "./support/fixtures";
import type { Nav } from "./support/nav";

/**
 * The running timer sits in the header of every signed-in page, and the
 * account button beside it is a phone's only navigation. A long description
 * once made the header wider than a phone, so every page scrolled sideways and
 * the account button sat off-screen. Nothing else on these pages is wide, so
 * the page's own width is the measure.
 */

// Common phone widths in the mobile project; on the desktop project, the
// narrowest width that still has the sidebar and a roomy one. The whole page
// must fit these.
const MOBILE_WIDTHS = [360, 390];
const DESKTOP_WIDTHS = [768, 1280];

// The narrowest phone width still in use (the first iPhone SE). The header
// must fit it, with the clock readable, though not every page does yet: the
// entry query's form fields are 320px wide before the page margin.
const NARROWEST_WIDTH = 320;

// A bucket or tag code saved before codes were held to 3 or 4 characters
// keeps its length (CLAUDE.md, Validation), so the header must keep the clock
// readable and the card in place with a longer one too: one wide enough to
// fill a phone's card on its own.
const LEGACY_CODE = "WWWWWWWWWWWWWWWW";

/**
 * Measured against the width the test set, not `window.innerWidth`: in the
 * mobile project Chromium widens the layout viewport to fit content that
 * overflows it, so the window grows with the page and an overflow would pass.
 */
async function expectFitsWidth(page: Page, width: number, where: string): Promise<void> {
	const scrollWidth = await page.evaluate(() => document.scrollingElement!.scrollWidth);
	expect(scrollWidth, `${where} is wider than the window`).toBeLessThanOrEqual(width);
	await expectAccountInView(page, width, where);
}

/** The header alone: it ends inside the window and nothing in it spills past its edge. */
async function expectHeaderFits(page: Page, width: number, where: string): Promise<void> {
	const header = await page.locator("header").evaluate((el) => ({
		right: el.getBoundingClientRect().right,
		scrollWidth: el.scrollWidth,
		clientWidth: el.clientWidth,
	}));
	expect(header.right, `${where} has a header wider than the window`).toBeLessThanOrEqual(width);
	expect(header.scrollWidth, `${where} has a header whose contents overflow it`).toBeLessThanOrEqual(header.clientWidth);
	await expectAccountInView(page, width, where);
}

/**
 * Opens a page and waits for its heading, which every page renders with its
 * content (the entry query's form waits for its own requests), so the width
 * measured is the page's and not a half-loaded one.
 */
async function openWithTimer(page: Page, nav: Nav, path: string): Promise<void> {
	await nav.open(path);
	await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
	await expect(page.locator("header").getByRole("button", { name: "Stop timer" })).toBeVisible();
}

/**
 * Nothing of the running timer reaches the buttons beside it: Quick entry and
 * the account button, a phone's only navigation. The card may not be wider
 * than its share of the header, but its contents could still spill past its
 * edge into the buttons' room without making the header itself any wider.
 */
async function expectTimerClearOfButtons(page: Page, where: string): Promise<void> {
	const { timerRight, buttonsLeft } = await page.locator("header").evaluate((header) => {
		let right = 0;
		// The timer is the first of the two groups in the header's row.
		for (const el of header.firstElementChild!.firstElementChild!.querySelectorAll("*")) {
			right = Math.max(right, el.getBoundingClientRect().right);
		}
		const left = (name: string) => header.querySelector(`[aria-label='${name}']`)!.getBoundingClientRect().left;
		return { timerRight: right, buttonsLeft: Math.min(left("Quick entry"), left("Account menu")) };
	});
	expect(timerRight, `${where} lets the timer run into the buttons beside it`).toBeLessThanOrEqual(buttonsLeft);
}

/** A valid code is never cut short: only longer legacy codes are. */
async function expectCodeInFull(page: Page, code: string, where: string): Promise<void> {
	const { scrollWidth, clientWidth } = await page.locator("header").getByText(code, { exact: true }).evaluate((el) => ({
		scrollWidth: el.scrollWidth,
		clientWidth: el.clientWidth,
	}));
	expect(scrollWidth, `${where} cuts the code ${code} short`).toBeLessThanOrEqual(clientWidth);
}

async function expectAccountInView(page: Page, width: number, where: string): Promise<void> {
	const account = await page.getByRole("button", { name: "Account menu" }).boundingBox();
	expect(account, `${where} has no account button`).not.toBeNull();
	expect(account!.x + account!.width, `${where} puts the account button off-screen`).toBeLessThanOrEqual(width);
}

type Box = { x: number; y: number; width: number; height: number };

function overlaps(a: Box, b: Box): boolean {
	return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/**
 * The elapsed time is the one thing on the card that must always be readable:
 * its text, not just its box, stays clear of the timer's buttons. The box can
 * be narrower than the text it holds, which then spills over its neighbours.
 */
async function expectClockClear(page: Page, where: string): Promise<void> {
	const header = page.locator("header");
	const text: Box = await header.getByText(/^\d+:\d{2}:\d{2}$/).evaluate((clock) => {
		const range = document.createRange();
		range.selectNodeContents(clock);
		const { x, y, width, height } = range.getBoundingClientRect();
		return { x, y, width, height };
	});

	for (const name of ["Stop timer", "Switch bucket", "More timer actions"]) {
		const button = await header.getByRole("button", { name }).boundingBox();
		expect(button, `${where} has no ${name} button`).not.toBeNull();
		expect(overlaps(text, button!), `${where} draws the clock under the ${name} button`).toBe(false);
	}
}

test.describe("the header", () => {
	test("fits a phone's width with and without a running timer @mobile", async ({ page, nav, api, isMobile }) => {
		const widths = isMobile ? MOBILE_WIDTHS : DESKTOP_WIDTHS;
		// The widest code a bucket can have (four letters) and, below, the widest
		// clock a running timer shows in a day.
		const bucket = await api.createBucket({ code: "WWWW" });
		const tag = await api.createTag();

		for (const width of widths) {
			await page.setViewportSize({ width, height: 800 });
			await nav.open("/dashboard");
			await expect(page.getByText("Nothing running")).toBeVisible();
			await expectFitsWidth(page, width, `/dashboard at ${width}px with nothing running`);
		}

		// A fifty-character description and a two-digit hour: the widest the
		// title and the clock get.
		const description = `Write the quarterly planning document ${uniqueSuffix()}`.padEnd(50, ".");
		await api.startFlow({ bucketId: bucket.Id, description, tagIds: [tag.Id], startTime: Math.floor(Date.now() / 1000) - (12 * 3600 + 34 * 60) });

		try {
			for (const width of widths) {
				await page.setViewportSize({ width, height: 800 });
				for (const path of ["/dashboard", `/day/${accountToday()}`, "/buckets", "/entryquery"]) {
					await openWithTimer(page, nav, path);
					await expectFitsWidth(page, width, `${path} at ${width}px with a timer running`);
					await expectClockClear(page, `${path} at ${width}px`);
					await expectTimerClearOfButtons(page, `${path} at ${width}px`);
					await expectCodeInFull(page, bucket.Code, `${path} at ${width}px`);
					await expectCodeInFull(page, tag.Code, `${path} at ${width}px`);
				}
			}

			if (isMobile) {
				await page.setViewportSize({ width: NARROWEST_WIDTH, height: 800 });
				for (const path of ["/dashboard", `/day/${accountToday()}`, "/buckets", "/entryquery"]) {
					await openWithTimer(page, nav, path);
					await expectHeaderFits(page, NARROWEST_WIDTH, `${path} at ${NARROWEST_WIDTH}px with a timer running`);
					await expectClockClear(page, `${path} at ${NARROWEST_WIDTH}px`);
					await expectTimerClearOfButtons(page, `${path} at ${NARROWEST_WIDTH}px`);
					await expectCodeInFull(page, bucket.Code, `${path} at ${NARROWEST_WIDTH}px`);
					await expectCodeInFull(page, tag.Code, `${path} at ${NARROWEST_WIDTH}px`);
				}
			}

			// Legacy bucket and tag codes, at each project's narrowest width. The
			// API no longer saves one, and the card fetches the timer while the
			// server renders the page, so the rendered codes are lengthened in
			// place; Vue leaves the text alone while the timer does not change.
			const narrowest = isMobile ? NARROWEST_WIDTH : DESKTOP_WIDTHS[0]!;
			await page.setViewportSize({ width: narrowest, height: 800 });
			await openWithTimer(page, nav, "/dashboard");
			for (const code of [bucket.Code, tag.Code]) {
				await page.locator("header").getByText(code, { exact: true }).evaluate((el, legacy) => { el.textContent = legacy; }, LEGACY_CODE);
			}
			await expectHeaderFits(page, narrowest, `/dashboard at ${narrowest}px with a legacy code`);
			await expectClockClear(page, `/dashboard at ${narrowest}px with a legacy code`);
			await expectTimerClearOfButtons(page, `/dashboard at ${narrowest}px with a legacy code`);

			// And the navigation is still in reach with the timer running.
			await nav.to("Tags");
			await expect(page).toHaveURL(/\/tags$/);
		} finally {
			await api.discardFlow(bucket.Id);
		}
	});

	test("keeps the timer's buttons on a short screen with many tags @mobile", async ({ page, nav, api }) => {
		// A 1280x720 desktop window zoomed to 400% is 320x180 CSS pixels, and
		// the header stays pinned there: its buttons must not end up below it.
		const bucket = await api.createBucket({ code: "MMMM" });
		// The sixteen codes made of W and M, the widest letters: wide chips, and
		// distinct, where random codes could collide and name one tag twice.
		const codes = Array.from({ length: 16 }, (_, i) => [3, 2, 1, 0].map((bit) => ((i >> bit) & 1 ? "M" : "W")).join(""));
		const tags = [];
		for (const code of codes) {
			tags.push(await api.createTag({ code }));
		}
		await api.startFlow({ bucketId: bucket.Id, description: "Many tags", tagIds: tags.map((tag) => tag.Id), startTime: Math.floor(Date.now() / 1000) - (12 * 3600 + 34 * 60) });

		try {
			await page.setViewportSize({ width: NARROWEST_WIDTH, height: 180 });
			await openWithTimer(page, nav, "/dashboard");
			for (const name of ["Stop timer", "Switch bucket", "More timer actions"]) {
				const button = await page.locator("header").getByRole("button", { name }).boundingBox();
				expect(button, `no ${name} button`).not.toBeNull();
				expect(button!.y + button!.height, `the ${name} button is below a 180px-high window`).toBeLessThanOrEqual(180);
			}
			// Three chips and a count of the rest, which the Adjust dialog lists,
			// all of it in the button's name too.
			await expect(page.locator("header").getByText("+13", { exact: true })).toBeVisible();
			await expect(page.locator("header").getByRole("button", { name: /^Edit tags / })).toHaveAccessibleName(/^Edit tags [WM]{4} [WM]{4} [WM]{4} \+13 more$/);
			// And the name contains the button's text as axe reads it (WCAG 2.5.3),
			// a rule axe keeps among its experimental ones.
			const labels = await new AxeBuilder({ page })
				.include("header")
				.options({ rules: { "label-content-name-mismatch": { enabled: true } } })
				.withRules(["label-content-name-mismatch"])
				.analyze();
			expect(labels.violations.map((violation) => violation.nodes.map((node) => node.html))).toEqual([]);

			// The dashboard's timer widget has the room, so it shows every tag.
			const widgets = await api.getWidgets();
			await api.setWidgets([...widgets, { widgetType: "current-flow", config: null }]);
			try {
				await page.setViewportSize({ width: 390, height: 800 });
				await openWithTimer(page, nav, "/dashboard");
				await expect(page.locator("main").getByRole("button", { name: /^Edit tags / })).toHaveAccessibleName(/^Edit tags( [WM]{4}){16}$/);
			} finally {
				await api.setWidgets(widgets);
			}
		} finally {
			await api.discardFlow(bucket.Id);
		}
	});
});

test("a phone switches between light and dark from the account menu", async ({ page, nav }) => {
	// The header has room for the switch itself only from md up.
	await page.setViewportSize({ width: 390, height: 844 });
	await nav.open("/dashboard");
	await expect(page.getByRole("button", { name: "Switch to dark mode" })).toBeHidden();
	await page.getByRole("button", { name: "Account menu" }).click();
	await page.getByRole("button", { name: "Switch to dark mode" }).click();
	await expect(page.locator("html")).toHaveClass(/dark/);
	await expect(page.getByRole("button", { name: "Switch to light mode" })).toBeVisible();
});
