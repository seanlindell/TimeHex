import { defineConfig } from "vitest/config";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
	test: {
		environment: "node",
		// LS Layerbase ships TypeScript source; vitest has to transform it.
		server: { deps: { inline: ["ls-layerbase"] } },
		globals: true,
		include: ["test/**/*.test.ts"],
		setupFiles: ["test/setup.ts"],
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
