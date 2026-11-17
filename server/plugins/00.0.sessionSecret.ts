import { sessionSecretMessage, sessionSecretProblem } from "../utils/sessionSecret";

/**
 * Refuses to start the server with a missing, placeholder or weak session
 * secret (`server/utils/sessionSecret.ts`). Named to sort before
 * `00.migrate.ts`, so a misconfigured instance stops before it touches the
 * database. Under `nuxt dev` it only warns, since a local dev server's
 * cookies matter to nobody else; prerendering during the build runs without
 * the runtime environment, so it is skipped there.
 */
export default defineNitroPlugin(() => {
	if (import.meta.prerender) return;

	// nuxt-auth-utils reads the environment variable first, then the runtime
	// config, so the check does too.
	const secret = process.env.NUXT_SESSION_PASSWORD || useRuntimeConfig().session?.password;
	const problem = sessionSecretProblem(secret);
	if (problem == null) return;

	if (import.meta.dev) {
		console.warn(`[TimeHex] ${sessionSecretMessage(problem)} A production server refuses to start like this.`);
		return;
	}

	console.error(`[TimeHex] Refusing to start: ${sessionSecretMessage(problem)}`);
	process.exit(1);
});
