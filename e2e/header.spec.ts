import { accountToday, uniqueSuffix } from "./support/data";
import { expect, test, type Page } from "./support/fixtures";

/**
 * The running timer sits in the header of every signed-in page, and the
 * account button beside it is a phone's only navigation. A long description
 * once made the header wider than a phone, so every page scrolled sideways and
 * the account button sat off-screen. Nothing else on these pages is wide, so
 * the page's own width is the measure.
 */

// Two common phone widths in the mobile project; on the desktop project, the
// narrowest width that still has the sidebar and a roomy one.
const MOBILE_WIDTHS = [360, 390];
const DESKTOP_WIDTHS = [768, 1280];

async function expectFitsWidth(page: Page, where: string): Promise<void> {
	const { scrollWidth, innerWidth } = await page.evaluate(() => ({
		scrollWidth: document.scrollingElement!.scrollWidth,
		innerWidth: window.innerWidth,
	}));
	expect(scrollWidth, `${where} is wider than the window`).toBeLessThanOrEqual(innerWidth);

	const account = await page.getByRole("button", { name: "Account menu" }).boundingBox();
	expect(account, `${where} has no account button`).not.toBeNull();
	expect(account!.x + account!.width, `${where} puts the account button off-screen`).toBeLessThanOrEqual(innerWidth);
}

test.describe("the header", () => {
	test("fits a phone's width with and without a running timer @mobile", async ({ page, nav, api, isMobile }) => {
		const widths = isMobile ? MOBILE_WIDTHS : DESKTOP_WIDTHS;
		const bucket = await api.createBucket();
		const tag = await api.createTag();

		for (const width of widths) {
			await page.setViewportSize({ width, height: 800 });
			await nav.open("/dashboard");
			await expect(page.getByText("Nothing running")).toBeVisible();
			await expectFitsWidth(page, `/dashboard at ${width}px with nothing running`);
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
					await expectFitsWidth(page, `${path} at ${width}px with a timer running`);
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
