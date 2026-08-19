import { defineConfig } from "vitest/config";
import vue from "@vitejs/plugin-vue";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
	plugins: [vue()],
	test: {
		environment: "node",
		globals: true,
		include: ["test/**/*.test.ts"],
	},
	resolve: {
		// Mirror the Nuxt path aliases so the service layer's `~~/shared/...`
		// (type-only) imports resolve when the test files are transpiled.
		alias: {
			"~~": root,
			"@@": root,
			"~": resolve(root, "app"),
			"@": resolve(root, "app"),
		},
	},
});
