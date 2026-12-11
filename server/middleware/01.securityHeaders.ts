import {
	isTokenPagePath,
	normalizeRequestPath,
	resolveCacheDirective,
} from "../utils/requestSecurity";

// Runs right after `00.bodyLimit.ts` on every request so response security and
// caching headers are attached before route handlers, SSR, or error rendering
// (SEC-5, SEC2-6).
export default defineEventHandler((event) => {
	const config = useRuntimeConfig(event);
	const baseUrl = typeof config.app?.baseURL === "string" ? config.app.baseURL : "/";
	const normalizedPath = normalizeRequestPath(event.path, baseUrl);

	// Reinforce the baseline security headers on normalized/trailing-slash paths
	// and ensure token pages always strip the Referer header.
	setResponseHeader(event, "X-Frame-Options", "DENY");
	setResponseHeader(event, "Content-Security-Policy", "frame-ancestors 'none'");
	setResponseHeader(event, "X-Content-Type-Options", "nosniff");
	setResponseHeader(
		event,
		"Referrer-Policy",
		isTokenPagePath(normalizedPath) ? "no-referrer" : "strict-origin-when-cross-origin",
	);

	const sessionCookieName = typeof config.session?.name === "string" && config.session.name.length > 0
		? config.session.name
		: "nuxt-session";
	const hasSessionCookie = Boolean(getCookie(event, sessionCookieName));
	const hasAuthHeader = Boolean(getRequestHeader(event, "authorization"));
	const cacheDirective = resolveCacheDirective(normalizedPath, hasSessionCookie || hasAuthHeader);

	if (cacheDirective === "no-store") {
		setResponseHeader(event, "Cache-Control", "no-store");
	} else if (cacheDirective === "vary-cookie") {
		appendResponseHeader(event, "Vary", "Cookie");
	}
});
