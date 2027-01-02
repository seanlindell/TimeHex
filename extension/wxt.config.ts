import { defineConfig } from "wxt";
import tailwindcss from "@tailwindcss/vite";

/**
 * One source, three builds (`pnpm build:chrome`, `build:firefox`,
 * `build:safari`). Everything is Manifest V3; what differs per browser:
 *
 * - Chrome (and Edge, Brave, Opera, Arc…) runs the background as a service
 *   worker. `tabs` is enough to read each tab's address, so the extension asks
 *   for no site access at all. Requests to the TimeHex server are plain CORS
 *   requests the server answers (`server/middleware/01.extensionCors.ts`),
 *   which is why a self-hosted server needs no extra permission either.
 * - Firefox runs it as an event page (`background.scripts`) and needs a
 *   gecko id and the data-collection declaration AMO requires.
 * - Safari (macOS and iOS) only tells an extension a tab's address on sites
 *   the person has allowed it, so it asks for every site; the person grants
 *   that in Safari's settings. It runs the background as a non-persistent
 *   page, which is what Safari on iOS requires, and has no notifications API.
 *   The iOS app and a Mac app in `ios/` carry the Safari build, since Safari
 *   extensions only ship inside an app (docs/browser-extension.md).
 */
export default defineConfig({
	modules: ["@wxt-dev/module-vue"],
	manifestVersion: 3,
	imports: false,
	vite: () => ({
		plugins: [tailwindcss()],
		server: { fs: { allow: [".."] } },
	}),
	// Mozilla rebuilds the extension from the sources zip (README.md), and it
	// imports from `shared/`, so the zip is made from the repository root. List
	// every path outside `extension/` the extension uses; `pnpm check:sources`
	// fails when one is missing.
	zip: {
		sourcesRoot: "..",
		includeSources: [
			".node-version",
			"LICENSE",
			"NOTICE",
			"extension/**",
			"shared/triggers/**",
			"shared/utils/clockFormat.ts",
		],
		excludeSources: [
			"extension/test/**",
			"extension/scripts/**",
			"extension/vitest.config.ts",
			"extension/stats.html",
		],
	},
	manifest: ({ browser }) => ({
		name: "TimeHex",
		description: "Your running timer and today's goals, plus triggers that start timers or redirect tabs as you browse.",
		permissions: [
			"storage",
			"alarms",
			"tabs",
			...(browser === "safari" ? [] : ["notifications"]),
		],
		...(browser === "safari" ? { host_permissions: ["<all_urls>"] } : {}),
		action: { default_title: "TimeHex" },
		...(browser === "firefox"
			? {
				browser_specific_settings: {
					gecko: {
						id: "browser-extension@timehex.net",
						strict_min_version: "140.0",
						// The extension sends the TimeHex server the account's
						// API key, and its timer actions tell the server when a
						// matching site was opened. Page addresses themselves
						// never leave the browser.
						data_collection_permissions: {
							required: ["authenticationInfo", "browsingActivity"],
						},
					},
				},
			}
			: {}),
	}),
	hooks: {
		"build:manifestGenerated": (wxt, manifest) => {
			if (wxt.config.browser !== "safari" || manifest.background == null) return;
			const background = manifest.background as { service_worker?: string; scripts?: string[] };
			const script = background.service_worker ?? background.scripts?.[0];
			if (script == null) return;
			manifest.background = { scripts: [script], persistent: false } as typeof manifest.background;
		},
	},
});
