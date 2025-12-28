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
				modules: [
				 "nuxt-auth-utils",
				 "nuxt-authorization",
				 "@vueuse/nuxt",
				 "@nuxt/icon",
				 "@nuxt/ui",
				 "@nuxt/eslint",
				 "@nuxtjs/tailwindcss",
				],
				css: ["~/assets/css/main.css"],
});