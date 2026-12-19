import { defineEventHandler, setResponseHeader, setResponseStatus } from "h3";
import { isMigrated } from "ls-layerbase/server/utils/migrationState";
import { normalizeRequestPath } from "../utils/requestSecurity";

// Nitro can accept requests while another process holds the migration lock.
// Keep API and SSR handlers off a partial schema. Health owns its own body
// and readiness logging, even when the app is mounted under a base path.
export default defineEventHandler((event) => {
	if (isMigrated()) return;
	const path = normalizeRequestPath(event.path, useRuntimeConfig(event).app.baseURL);
	if (path === "/api/health") return;

	setResponseHeader(event, "Cache-Control", "no-store");
	setResponseHeader(event, "Retry-After", 2);
	setResponseStatus(event, 503);
	return { Status: "unavailable" };
});
