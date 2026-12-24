import { emailConfigProblems } from "~~/shared/server/emailConfig";

/** Warns at boot about email settings that would send broken mail or none. */
export default defineNitroPlugin(() => {
	if (import.meta.prerender) return;

	for (const problem of emailConfigProblems()) {
		console.warn(`[TimeHex] ${problem}`);
	}
});
