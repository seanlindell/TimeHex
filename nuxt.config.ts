// This shouldn't be needed, but TypeScript is complaining without it.
import { defineNuxtConfig } from "nuxt/config";

// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
	compatibilityDate: "2024-04-03",
	devtools: {
		enabled: true,
		timeline: {
			enabled: true,
		},
	},
	dayjs: {
		locales: ["en"],
		plugins: ["relativeTime", "utc", "timezone"],
		defaultLocale: "en",
		defaultTimezone: "America/New_York",
	},
	modules: [
		"nuxt-auth-utils",
		"nuxt-authorization",
		"@vueuse/nuxt",
		"@nuxt/ui",
		"@nuxtjs/tailwindcss",
		"@nuxt/icon",
		"dayjs-nuxt",
	],
});
