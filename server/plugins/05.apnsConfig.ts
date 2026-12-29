import { apnsConfigProblems } from "~~/app/utils/server/push/apnsConfig";

/** Warns at boot about APNs settings that switch push off or would fail every push. */
export default defineNitroPlugin(() => {
	if (import.meta.prerender) return;

	for (const problem of apnsConfigProblems()) {
		console.warn(`[TimeHex] ${problem}`);
	}
});
