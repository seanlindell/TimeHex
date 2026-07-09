// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
	compatibilityDate: "2024-04-03",
	devtools: {
		enabled: true,
		timeline: {
			enabled: true,
		},
	},
	modules: [
		"nuxt-auth-utils",
		"nuxt-authorization",
		"nuxt-charts",
		"@vueuse/nuxt",
		"@nuxt/icon",
		"@nuxt/ui",
		"@nuxt/eslint",
		"@nuxtjs/tailwindcss",
		"@nuxt/scripts",
		"@nuxtjs/turnstile",
	],
	css: ["~/assets/css/main.css"],
	routeRules: {
		// The Custom Query page became Entry Query; keep old bookmarks working.
		"/customquery": { redirect: "/entryquery" },
	},
});