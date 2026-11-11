import { expect, test } from "./support/fixtures";

/**
 * Every icon is Lucide, from the locally installed collection (`icon` in
 * nuxt.config.ts): the names in the source are compiled into the client
 * bundle, Nuxt UI's own defaults are served by this server, and nothing may
 * fall back to the Iconify API — a self-hosted or offline instance must not
 * need it. A @nuxt/icon or @nuxt/ui upgrade can quietly change any of that.
 */
test("icons render from the app itself and nothing is fetched from another origin", async ({ page, nav, baseURL }) => {
	const origin = new URL(baseURL!).origin;
	const elsewhere: string[] = [];
	page.on("request", (request) => {
		const url = request.url();
		if (!url.startsWith("data:") && new URL(url).origin !== origin) elsewhere.push(url);
	});

	// The dashboard and catalog render the source's own icons; the settings page
	// adds Nuxt UI's defaults (select chevrons, checkbox ticks).
	for (const path of ["/dashboard", "/buckets", "/settings"]) {
		await nav.open(path);
		await page.waitForLoadState("networkidle");

		const icons = await page.locator("span.iconify").evaluateAll((spans) =>
			spans
				.filter((span) => span.getClientRects().length > 0)
				.map((span) => ({
					name: span.className,
					drawn: getComputedStyle(span).maskImage.startsWith('url("data:image/svg+xml'),
					width: span.getBoundingClientRect().width,
				})),
		);

		expect(icons.length, `icons on ${path}`).toBeGreaterThan(0);
		for (const icon of icons) {
			expect(icon.drawn, `${icon.name} on ${path} has no SVG`).toBe(true);
			expect(icon.width, `${icon.name} on ${path} has no size`).toBeGreaterThan(0);
		}
	}

	expect(elsewhere).toEqual([]);
});
