import { fileURLToPath } from "node:url";

// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
	// LS Layerbase: shared plumbing (migrations on boot, the health probe, the DI
	// container), pinned to a release tag in package.json. See #228.
	extends: ["ls-layerbase"],
	compatibilityDate: "2024-04-03",
	app: {
		head: {
			htmlAttrs: { lang: "en" },
		},
	},
	devtools: {
		enabled: true,
		timeline: {
			enabled: true,
		},
	},
	modules: [
		"nuxt-auth-utils",
		"nuxt-authorization",
		"@vueuse/nuxt",
		"@nuxt/icon",
		"@nuxt/ui",
		"@nuxt/eslint",
		"@nuxt/scripts",
		"@nuxtjs/turnstile",
	],
	// Keep Turnstile off by default in dev as well as production (PLAT-2).
	// `@nuxtjs/turnstile` otherwise injects Cloudflare's always-pass test keys
	// under `nuxt dev`, which turns on CAPTCHA for the minimal two-variable dev
	// setup and requires reaching Cloudflare offline. Setting both keys via
	// NUXT_PUBLIC_TURNSTILE_SITE_KEY / NUXT_TURNSTILE_SECRET_KEY at runtime
	// still opts in.
	turnstile: {
		siteKey: "",
		secretKey: "",
	},
	css: ["~/assets/css/main.css"],
	icon: {
		// Every icon comes from the locally installed Lucide collection
		// (@iconify-json/lucide). The ones the source names are compiled into
		// the client bundle, the rest (Nuxt UI's defaults) are served by this
		// server, and nothing falls back to api.iconify.design — a self-hosted
		// or offline instance must not need it.
		clientBundle: { scan: true },
		fallbackToApi: false,
		// Icon CSS stays outside every cascade layer, so an icon is always
		// 1em: the size of the text around it, or of its `size` prop. Nuxt UI
		// asks for a layer (`base`), where the `size-*` utilities on its own
		// components (and on ours) would win instead. Before Nuxt UI 4.6 that
		// request arrived after this module had already set up (it is listed
		// first above) and changed nothing, so every icon the app shipped with
		// was 1em; since 4.6 it arrives first, and the icons grew. The empty
		// string is a value, so Nuxt UI's default does not replace it, and
		// @nuxt/icon reads it as "no layer". Size an icon with `size` or a
		// `text-*` class, never `size-*`. e2e/icons.spec.ts holds this in place.
		cssLayer: "",
	},
	hooks: {
		// Nuxt lists every file a page might use as a hint in its HTML, and the
		// browser downloads them all once the page is ready.
		"build:manifest"(manifest) {
			for (const resource of Object.values(manifest)) {
				// Images: the landing page has each screenshot in both color modes, and
				// the hints would fetch the hidden half too. The browser fetches the
				// ones it shows without them (PublicScreenshot.vue).
				if (resource.resourceType === "image") resource.prefetch = false;
				// The chart engine: over half a megabyte, listed on every page that can
				// lead to a chart, the dashboard among them. A page that draws one
				// imports it anyway. The chunk is named after the component that holds
				// echarts (BaseChart.vue); e2e/page-weight.spec.ts fails if that changes.
				if (resource.name === "BaseChart") resource.prefetch = false;
			}
		},
		"nitro:config"(config) {
			if (config.dev || typeof config.errorHandler !== "string") return;
			config.alias ??= {};
			config.alias["#timehex-nuxt-error-handler"] = config.errorHandler;
			config.errorHandler = fileURLToPath(new URL("./server/error-handler.mjs", import.meta.url));
		},
	},
	nitro: {
		// Turns on Nitro's build-time extraction of `defineRouteMeta({ openAPI })`.
		// `openAPI.production` stays unset on purpose: Nitro's own `/_openapi.json`
		// lists every route, internal ones included, so it is dev-only here. The
		// public spec is `server/routes/openapi.json.get.ts`, which keeps only the
		// routes that describe themselves (`server/utils/publicApiSpec.ts`).
		experimental: { openAPI: true },
	},
	routeRules: {
		// Framing, MIME-sniffing and referrer policies on every route (SEC-5).
		// `frame-ancestors 'none'` only restricts embedding this app in a frame,
		// so top-level OAuth redirects/form_post and Turnstile/API docs stay intact.
		"/**": {
			headers: {
				"X-Frame-Options": "DENY",
				"Content-Security-Policy": "frame-ancestors 'none'",
				"X-Content-Type-Options": "nosniff",
				"Referrer-Policy": "strict-origin-when-cross-origin",
			},
		},
		// Token pages carry secret tokens in the query string: never leak them
		// via Referer or allow caching (SEC-5, SEC2-6).
		"/resetpassword": {
			headers: {
				"Referrer-Policy": "no-referrer",
				"Cache-Control": "no-store",
			},
		},
		"/verifyemail": {
			headers: {
				"Referrer-Policy": "no-referrer",
				"Cache-Control": "no-store",
			},
		},
		"/confirmemailchange": {
			headers: {
				"Referrer-Policy": "no-referrer",
				"Cache-Control": "no-store",
			},
		},
		"/cancelemailchange": {
			headers: {
				"Referrer-Policy": "no-referrer",
				"Cache-Control": "no-store",
			},
		},
		// Never cache API responses in browser, proxy or iOS URLCache (SEC2-6).
		"/api/**": {
			headers: {
				"Cache-Control": "no-store",
			},
		},
		// The Custom Query page became Entry Query; keep old bookmarks working.
		"/customquery": { redirect: "/entryquery" },
	},
});