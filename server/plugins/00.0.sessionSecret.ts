import { sessionSecretMessage, sessionSecretProblem, sessionSecretsToCheck } from "../utils/sessionSecret";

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

	// The values the server will really sign with (`sessionSecretsToCheck`).
	const runtimeConfig = useRuntimeConfig();
	const secrets = sessionSecretsToCheck(process.env, runtimeConfig.nitro?.envPrefix, runtimeConfig.session?.password);
	for (const { name, value } of secrets) {
		const problem = sessionSecretProblem(value);
		if (problem == null) continue;

		if (import.meta.dev) {
			console.warn(`[TimeHex] ${sessionSecretMessage(problem, name)} A production server refuses to start like this.`);
			continue;
		}

		console.error(`[TimeHex] Refusing to start: ${sessionSecretMessage(problem, name)}`);
		process.exit(1);
	}
});
