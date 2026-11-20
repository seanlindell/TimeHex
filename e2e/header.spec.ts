import { accountToday, uniqueSuffix } from "./support/data";
import { expect, test, type Page } from "./support/fixtures";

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
					await nav.open(path);
					await expect(page.getByRole("button", { name: "Stop timer" })).toBeVisible();
					await expectFitsWidth(page, width, `${path} at ${width}px with a timer running`);
					await expectClockClear(page, `${path} at ${width}px`);
				}
			}

			if (isMobile) {
				await page.setViewportSize({ width: NARROWEST_WIDTH, height: 800 });
				for (const path of ["/dashboard", `/day/${accountToday()}`, "/buckets", "/entryquery"]) {
					await nav.open(path);
					await expect(page.getByRole("button", { name: "Stop timer" })).toBeVisible();
					await expectHeaderFits(page, NARROWEST_WIDTH, `${path} at ${NARROWEST_WIDTH}px with a timer running`);
					await expectClockClear(page, `${path} at ${NARROWEST_WIDTH}px`);
				}
			}

			// And the navigation is still in reach with the timer running.
			await nav.to("Tags");
			await expect(page).toHaveURL(/\/tags$/);
		} finally {
			await api.discardFlow(bucket.Id);
		}
	});
});
