import { defineConfig } from "vitest/config";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));

/**
 * The integration suite: the same repositories and services the app runs, over
 * a real PostgreSQL database that the run creates, migrates and drops itself.
 *
 * It is deliberately a second config rather than a second directory in the
 * first one. `pnpm test` has to stay a few seconds long and need nothing
 * installed; this one needs a database and is allowed to take longer.
 */
export default defineConfig({
	test: {
		environment: "node",
		// LS Layerbase ships TypeScript source; vitest has to transform it.
		server: { deps: { inline: ["ls-layerbase"] } },
		globals: true,
		include: ["test-integration/**/*.test.ts"],
		globalSetup: ["test-integration/setup/globalSetup.ts"],
		setupFiles: ["test-integration/setup/setupFile.ts"],
		// One database for the whole run, so files must not run at the same
		// time: they would interleave in it, and the concurrency tests need to
		// be the only thing racing when they measure a race. Tests isolate
		// themselves by owning their own users rather than by owning a schema.
		fileParallelism: false,
		// Starting a cluster and replaying every migration is slower than the
		// unit suite's nothing-at-all.
		hookTimeout: 120_000,
		testTimeout: 30_000,
	},
	resolve: {
		// Mirror the Nuxt path aliases so `~~/shared/...` and
		// `~~/app/utils/server/...` resolve the same way they do in the app.
		alias: {
			"~~": root,
			"@@": root,
			"~": resolve(root, "app"),
			"@": resolve(root, "app"),
		},
	},
});
