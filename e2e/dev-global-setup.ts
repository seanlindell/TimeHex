import { DEV, setUp } from "./global-setup";

/**
 * Global setup for the dev-server check (`pnpm test:dev`): the same throwaway
 * database as the browser suite, with `nuxt dev` serving it instead of the
 * production build. See `startDevServer` in support/environment.ts.
 */
export default function devGlobalSetup() {
	return setUp(DEV);
}
