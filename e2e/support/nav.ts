import { expect, type Page } from "@playwright/test";

/** The pages the app's own navigation links to, by their link text. */
export type NavTarget = "Dashboard" | "Buckets" | "Goals" | "Tags" | "Entry Query" | "Day Summary" | "Month Report" | "Settings";

/**
 * Navigation the way a user does it, at either width.
 *
 * Above Tailwind's `md` (768px) the links live in the sidebar. Below it the
 * sidebar is `hidden`: three of the links sit in the tab bar at the bottom and
 * the rest behind its Menu button, so the helper opens that when the link is
 * not visible. Tests call `nav.to("Buckets")` and never care which it was.
 */
/**
 * `page.goto` that returns once Nuxt has hydrated.
 *
 * `goto` resolves on `load`, which is before the page's Suspense has resolved,
 * and until then the server-rendered inputs and buttons are inert: a click
 * goes nowhere and a typed value never reaches `v-model`. Nuxt flips
 * `isHydrating` on `app:suspense:resolve`, and the app instance Vue leaves on
 * the root element is the one place that flag can be read from outside.
 */
export async function open(page: Page, path: string, options: { timeout?: number } = {}): Promise<void> {
	await page.goto(path);
	await page.waitForFunction(nuxtHasHydrated, undefined, options);
}

/** Runs in the browser: whether Nuxt has finished hydrating the page. See `open`. */
export function nuxtHasHydrated(): boolean {
	const root = document.getElementById("__nuxt") as (HTMLElement & { __vue_app__?: { config: { globalProperties: { $nuxt?: { isHydrating: boolean } } } } }) | null;
	return root?.__vue_app__?.config.globalProperties.$nuxt?.isHydrating === false;
}

export class Nav {
	constructor(private readonly page: Page) {}

	/** See `open`. */
	async open(path: string): Promise<void> {
		await open(this.page, path);
	}

	/**
	 * Opens `path` as an instance with the marketing pages off shows it. The
	 * run's server has them on (`environment.ts`), so this switches them off in
	 * the browser, on a page that does not depend on them, and navigates there.
	 */
	async openWithoutMarketingPages(path: string): Promise<void> {
		await this.open("/confirmemailchange");
		await this.page.evaluate(async (to) => {
			type Nuxt = { $config: { public: { marketingPages: boolean } }; $router: { push: (path: string) => Promise<unknown> } };
			const nuxt = (window as unknown as { useNuxtApp: () => Nuxt }).useNuxtApp();
			nuxt.$config.public.marketingPages = false;
			// A page that answers 404 rejects the navigation and shows the error
			// page; what is on screen is the caller's to check.
			await nuxt.$router.push(to).catch(() => undefined);
		}, path);
	}

	async to(target: NavTarget): Promise<void> {
		const visibleLink = () => this.page.getByRole("link", { name: target, exact: true }).filter({ visible: true }).first();

		if (!(await visibleLink().isVisible())) {
			await this.page.getByRole("button", { name: "Menu", exact: true }).click();
		}

		await visibleLink().click();
	}

	/** The header popover holding the username, Settings and Logout. */
	async openAccountMenu(): Promise<void> {
		await this.page.getByRole("button", { name: "Account menu" }).click();
		await expect(this.page.getByRole("button", { name: "Logout" })).toBeVisible();
	}

	async logout(): Promise<void> {
		await this.openAccountMenu();
		await this.page.getByRole("button", { name: "Logout" }).click();
		await this.page.waitForURL("**/login");
	}
}
