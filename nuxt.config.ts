// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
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
		"@nuxtjs/tailwindcss",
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
		// Put the icon rules in a cascade layer. Unlayered, their `width: 1em`
		// beats every Tailwind `size-*` utility (which live in `@layer
		// utilities`), so an icon could only ever be sized by its font size.
		cssLayer: "components",
	},
	routeRules: {
		// The Custom Query page became Entry Query; keep old bookmarks working.
		"/customquery": { redirect: "/entryquery" },
	},
});