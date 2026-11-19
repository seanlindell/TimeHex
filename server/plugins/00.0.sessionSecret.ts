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

	// Check the value nuxt-auth-utils will seal sessions with, looked up the
	// way it does (`_useSession`): the environment variable named by Nitro's
	// prefix wins whenever it is set, even when empty, and only an unset one
	// falls back to the runtime config.
	const runtimeConfig = useRuntimeConfig();
	const envKey = `${runtimeConfig.nitro?.envPrefix || "NUXT_"}SESSION_PASSWORD`;
	const envValue = process.env[envKey];
	const secret = envValue !== undefined ? envValue : runtimeConfig.session?.password;
	const problem = sessionSecretProblem(secret);
	if (problem == null) return;

	if (import.meta.dev) {
		console.warn(`[TimeHex] ${sessionSecretMessage(problem)} A production server refuses to start like this.`);
		return;
	}

	console.error(`[TimeHex] Refusing to start: ${sessionSecretMessage(problem)}`);
	process.exit(1);
});
