import { defineConfig } from "vitest/config";
import { WxtVitest } from "wxt/testing/vitest-plugin";

export default defineConfig({
	plugins: [WxtVitest()],
	test: {
		globals: true,
		environment: "node",
		include: ["test/**/*.test.ts"],
		// The fake browser keeps its storage between tests unless reset.
		setupFiles: ["test/setup.ts"],
	},
});
