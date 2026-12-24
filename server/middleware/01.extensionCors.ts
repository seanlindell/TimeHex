import { appendResponseHeader, defineEventHandler, getRequestHeader, setResponseHeader, setResponseStatus } from "h3";
import { isApiPath, isBrowserExtensionOrigin, normalizeRequestPath } from "../utils/requestSecurity";

/**
 * Lets browser extensions call the API (the TimeHex extension, `extension/`).
 *
 * An extension's background worker is a cross-origin client. Chrome and
 * Firefox would skip CORS for a site the extension holds a host permission
 * for, but asking for one per self-hosted server means a permission prompt,
 * and Safari grants site access per site at the user's discretion, so the
 * extension holds none and the server answers CORS instead — for extension
 * origins only (`isBrowserExtensionOrigin`), and never with credentials:
 * `Access-Control-Allow-Credentials` is not sent, so a browser neither
 * attaches the session cookie to such a request after a preflight nor
 * exposes a cookie-authenticated response. What an extension can do is what
 * the API key it sends allows, which is the point.
 *
 * Runs before the CSRF check (`02.csrfProtection.ts`, which lets the same
 * origins through) and the migration gate, so a preflight is answered even
 * while the server is starting.
 */
export default defineEventHandler((event) => {
	const origin = getRequestHeader(event, "origin");
	if (!isBrowserExtensionOrigin(origin)) return;

	const config = useRuntimeConfig(event);
	const baseUrl = typeof config.app?.baseURL === "string" ? config.app.baseURL : "/";
	if (!isApiPath(normalizeRequestPath(event.path, baseUrl))) return;

	setResponseHeader(event, "Access-Control-Allow-Origin", origin!.trim());
	appendResponseHeader(event, "Vary", "Origin");

	if (event.method.toUpperCase() === "OPTIONS") {
		setResponseHeader(event, "Access-Control-Allow-Methods", "GET, POST");
		setResponseHeader(event, "Access-Control-Allow-Headers", "Authorization, Content-Type");
		setResponseHeader(event, "Access-Control-Max-Age", 600);
		setResponseStatus(event, 204);
		return "";
	}
});
