import { defineEventHandler, getRequestHeader, setResponseHeader, setResponseStatus } from "h3";
import { isMcpClientPath, normalizeRequestPath } from "../utils/requestSecurity";

/**
 * Lets an AI assistant that runs in a web page call `/mcp` and sign in
 * (`isMcpClientPath` says which routes, and why any origin may). Never with
 * credentials, so a browser sends no cookie along.
 *
 * Runs before the CSRF check, the migration gate and `/mcp`'s own 401: a
 * preflight carries no token, and the page has to be able to read that 401 to
 * learn where to sign in.
 */
export default defineEventHandler((event) => {
	if (getRequestHeader(event, "origin") === undefined) return;

	const config = useRuntimeConfig(event);
	const baseUrl = typeof config.app?.baseURL === "string" ? config.app.baseURL : "/";
	if (!isMcpClientPath(normalizeRequestPath(event.path, baseUrl))) return;

	setResponseHeader(event, "Access-Control-Allow-Origin", "*");
	setResponseHeader(event, "Access-Control-Expose-Headers", "WWW-Authenticate, Retry-After");

	if (event.method.toUpperCase() === "OPTIONS") {
		setResponseHeader(event, "Access-Control-Allow-Methods", "GET, POST, DELETE");
		// The protocol keeps adding `Mcp-*` headers. The wildcard covers them
		// all, but never `Authorization`, which has to be named.
		setResponseHeader(event, "Access-Control-Allow-Headers", "Authorization, *");
		setResponseHeader(event, "Access-Control-Max-Age", 600);
		setResponseStatus(event, 204);
		return "";
	}
});
