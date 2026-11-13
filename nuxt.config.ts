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
	css: ["~/assets/css/main.css"],
	icon: {
		// Every icon comes from the locally installed Lucide collection
		// (@iconify-json/lucide). The ones the source names are compiled into
		// the client bundle, the rest (Nuxt UI's defaults) are served by this
		// server, and nothing falls back to api.iconify.design — a self-hosted
		// or offline instance must not need it.
		clientBundle: { scan: true },
		fallbackToApi: false,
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
		// The Custom Query page became Entry Query; keep old bookmarks working.
		"/customquery": { redirect: "/entryquery" },
	},
});