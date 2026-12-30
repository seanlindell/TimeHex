/**
 * Request-level security helpers shared by the security-headers and CSRF
 * middleware: path normalization, response cache policy (SEC2-6), and
 * cross-site mutating request rejection (SEC-10).
 */

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * Mutating routes that legitimately receive cross-site POSTs and verify them
 * with their own cryptographic proof instead of browser origin checks:
 * - `/api/auth/appleweb`: Apple's cross-site `form_post` OAuth callback
 *   (protected by the signed `apple_oauth_flow` state cookie).
 * - `/api/billing/webhook`: Paddle's server-to-server billing webhook
 *   (protected by the `Paddle-Signature` HMAC).
 */
const CSRF_EXEMPT_PATHS = new Set([
	"/api/auth/appleweb",
	"/api/billing/webhook",
]);

/**
 * What an AI assistant calls (docs/mcp.md). Some run in a web page of their
 * own, so any origin may call these, and `01.mcpCors.ts` lets it read the
 * answer. That is safe because none of them looks at the session cookie: the
 * credential is the token, key or code the caller sends itself, so there is
 * nothing to forge. Never add a route here that reads the session.
 */
const MCP_CLIENT_PATHS = new Set([
	"/mcp",
	"/oauth/register",
	"/oauth/token",
	"/.well-known/oauth-authorization-server",
	"/.well-known/oauth-protected-resource",
	"/.well-known/oauth-protected-resource/mcp",
]);

/**
 * CORS-safelisted content types that a plain cross-site HTML `<form>` or
 * `no-cors` fetch can send without triggering a preflight. Every non-exempt
 * `/api/*` mutation in TimeHex uses JSON or an empty body (web `$fetch`,
 * iOS `APIClient`, and API-key scripts alike), so refusing these closes login
 * and API CSRF even if a browser omits `Origin` and `Sec-Fetch-Site`.
 */
const DISALLOWED_API_CONTENT_TYPES = new Set([
	"application/x-www-form-urlencoded",
	"multipart/form-data",
	"text/plain",
]);

/**
 * The schemes browsers give an extension's own pages and background worker.
 * A web page can never send one as its `Origin`: the browser sets that header,
 * and only extension contexts have these origins. Edge reports its extensions
 * as `chrome-extension:` too; `extension:` is listed for Chromium forks that
 * use the bare name.
 */
const BROWSER_EXTENSION_SCHEMES = new Set([
	"chrome-extension:",
	"moz-extension:",
	"safari-web-extension:",
	"extension:",
]);

/** Pages whose query string carries one-time secret tokens. */
const TOKEN_PAGE_PATHS = new Set([
	"/resetpassword",
	"/verifyemail",
	"/confirmemailchange",
	"/cancelemailchange",
]);

/**
 * Public routes that carry no user data when requested without credentials.
 * When a signed-in request arrives on one of these pages, `nuxt-auth-utils`
 * still serializes the user's session into `__NUXT_DATA__`, so the middleware
 * switches to `Cache-Control: no-store` whenever credentials are present.
 */
const ANONYMOUS_PUBLIC_PAGES = new Set([
	"/",
	"/pricing",
	"/terms",
	"/privacy",
	"/refund",
	"/contact",
	"/apidocumentation",
]);

/** Server routes intentionally left cacheable (not under `/api/`). */
const CACHEABLE_SERVER_PATHS = new Set([
	"/openapi.json",
	"/.well-known/apple-app-site-association",
]);

/**
 * Strips the query string, optional `baseURL` prefix, percent-encoding, and
 * trailing slashes (keeping `"/"` intact) so security checks cannot be bypassed
 * with `/%61pi/...` or `/resetpassword/`.
 */
export function normalizeRequestPath(rawPath: string, baseUrl = "/"): string {
	const queryStart = rawPath.indexOf("?");
	let pathname = queryStart === -1 ? rawPath : rawPath.slice(0, queryStart);

	try {
		pathname = decodeURIComponent(pathname);
	} catch {
		// Malformed percent-encoding stays as-is; it will fail exact matches and
		// fall into the conservative default branches.
	}

	const trimmedBase = baseUrl.replace(/\/+$/, "");
	if (trimmedBase.length > 0 && trimmedBase !== "/") {
		if (pathname === trimmedBase) {
			pathname = "/";
		} else if (pathname.startsWith(`${trimmedBase}/`)) {
			pathname = pathname.slice(trimmedBase.length);
		}
	}

	pathname = pathname.replace(/\/{2,}/g, "/");
	if (pathname.length > 1) {
		pathname = pathname.replace(/\/+$/, "");
	}

	return pathname || "/";
}

/**
 * Whether an `Origin` header names a browser extension (the TimeHex extension
 * in `extension/`, or any other). Exact scheme and a host, nothing else.
 */
export function isBrowserExtensionOrigin(origin: string | undefined): boolean {
	if (typeof origin !== "string") return false;
	const trimmed = origin.trim();
	if (trimmed.length === 0 || trimmed.endsWith("/")) return false;
	try {
		const parsed = new URL(trimmed);
		return BROWSER_EXTENSION_SCHEMES.has(parsed.protocol)
			&& parsed.host.length > 0
			&& parsed.username === ""
			&& parsed.password === ""
			&& (parsed.pathname === "" || parsed.pathname === "/")
			&& parsed.search === ""
			&& parsed.hash === "";
	} catch {
		return false;
	}
}

export function isTokenPagePath(normalizedPath: string): boolean {
	return TOKEN_PAGE_PATHS.has(normalizedPath.toLowerCase());
}

export function isMcpClientPath(normalizedPath: string): boolean {
	return MCP_CLIENT_PATHS.has(normalizedPath.toLowerCase());
}

export function isApiPath(normalizedPath: string): boolean {
	const lower = normalizedPath.toLowerCase();
	return lower === "/api" || lower.startsWith("/api/");
}

export function isStaticOrPublicAssetPath(normalizedPath: string): boolean {
	const lower = normalizedPath.toLowerCase();
	return (
		CACHEABLE_SERVER_PATHS.has(lower)
		|| lower.startsWith("/_nuxt/")
		|| lower.startsWith("/_ipx/")
		|| lower.startsWith("/.well-known/")
	);
}

/**
 * Decides the response caching directive for a request:
 * - `"no-store"`: every `/api/**` route, token pages, all authenticated
 *   requests (whose SSR payload carries the user's session), and every
 *   non-public SSR page.
 * - `"vary-cookie"`: anonymous visits to public pages so a shared cache never
 *   mixes signed-out and signed-in HTML.
 * - `"none"`: static assets and explicitly cacheable public documents
 *   (`/openapi.json`, `/.well-known/apple-app-site-association`).
 */
export function resolveCacheDirective(
	normalizedPath: string,
	isAuthenticated: boolean,
): "no-store" | "vary-cookie" | "none" {
	if (isStaticOrPublicAssetPath(normalizedPath)) {
		return "none";
	}
	if (isApiPath(normalizedPath) || isTokenPagePath(normalizedPath) || isAuthenticated) {
		return "no-store";
	}
	if (ANONYMOUS_PUBLIC_PAGES.has(normalizedPath.toLowerCase())) {
		return "vary-cookie";
	}
	return "no-store";
}

export interface CsrfCheckInput {
	method: string;
	normalizedPath: string;
	secFetchSite?: string;
	origin?: string;
	host?: string;
	forwardedHost?: string;
	forwardedProto?: string;
	isTls?: boolean;
	contentType?: string;
}

export type CsrfCheckResult =
	| { ok: true }
	| { ok: false; statusCode: 403 | 415; code: "csrf_rejected" | "unsupported_media_type"; message: string };

function firstCommaValue(value: string | undefined): string | undefined {
	if (typeof value !== "string") return undefined;
	const first = value.split(",")[0]?.trim();
	return first && first.length > 0 ? first : undefined;
}

function parseOriginHeader(rawOrigin: string): { protocol: "http:" | "https:"; host: string } | null {
	const trimmed = rawOrigin.trim();
	if (trimmed.length === 0 || trimmed.toLowerCase() === "null" || trimmed.endsWith("/")) {
		return null;
	}
	try {
		const parsed = new URL(trimmed);
		if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
			return null;
		}
		if (parsed.username !== "" || parsed.password !== "" || parsed.pathname !== "/" || parsed.search !== "" || parsed.hash !== "") {
			return null;
		}
		return { protocol: parsed.protocol, host: parsed.host.toLowerCase() };
	} catch {
		return null;
	}
}

function normalizeHostForProtocol(rawHost: string | undefined, protocol: "http:" | "https:"): string | null {
	const trimmed = rawHost?.trim();
	if (!trimmed || /[\s/\\@#?]/.test(trimmed)) {
		return null;
	}
	try {
		const parsed = new URL(`${protocol}//${trimmed}`);
		if (parsed.username !== "" || parsed.password !== "" || parsed.pathname !== "/" || parsed.search !== "" || parsed.hash !== "") {
			return null;
		}
		return parsed.host.toLowerCase();
	} catch {
		return null;
	}
}

function parseMediaType(contentType: string | undefined): string | null {
	if (typeof contentType !== "string") return null;
	const mediaType = contentType.split(";")[0]?.trim().toLowerCase();
	return mediaType && mediaType.length > 0 ? mediaType : null;
}

/**
 * Refuses cross-site browser mutations (including login CSRF via plain HTML
 * forms, SEC-10) while keeping native clients (iOS `APIClient`), API-key
 * scripts, Apple's `form_post` callback, and Paddle's billing webhook working.
 */
export function checkCsrfRequest(input: CsrfCheckInput): CsrfCheckResult {
	if (!MUTATING_METHODS.has(input.method.toUpperCase())) {
		return { ok: true };
	}

	const lowerPath = input.normalizedPath.toLowerCase();
	if (CSRF_EXEMPT_PATHS.has(lowerPath) || isMcpClientPath(lowerPath)) {
		return { ok: true };
	}

	// A browser extension's request (the TimeHex extension, `extension/`)
	// carries the extension's own origin. No web page can claim that origin,
	// and the request reaches the API only through the CORS preflight that
	// `01.extensionCors.ts` answers for extension origins alone, without
	// credentials, so cookies never ride along. Origin and Fetch Metadata
	// therefore say nothing about forgery here; the content-type rule below
	// still applies.
	const fromExtension = isApiPath(lowerPath) && isBrowserExtensionOrigin(input.origin);

	// 1. Fetch Metadata: modern browsers always report whether a request came
	//    from the same origin. Refuse `cross-site`, `same-site` (sibling
	//    subdomains), and unknown/empty values.
	const fetchSite = input.secFetchSite?.trim().toLowerCase();
	if (!fromExtension && fetchSite !== undefined) {
		const site = fetchSite;
		if (site !== "same-origin" && site !== "none") {
			return {
				ok: false,
				statusCode: 403,
				code: "csrf_rejected",
				message: "Cross-site request forbidden",
			};
		}
	}

	// 2. Origin check: whenever a browser includes `Origin`, require it to match
	//    this server's host (and HTTPS when the request arrived over HTTPS).
	//    Firefox sends `Origin: null` for a request from an extension that has
	//    access to this site, and marks it `Sec-Fetch-Site: same-origin`; a
	//    page cannot set that header, and a sandboxed or opaque cross-site
	//    context is reported as `cross-site`, which step 1 already refused.
	const nullOriginFromSameSite = input.origin?.trim().toLowerCase() === "null" && fetchSite === "same-origin";
	if (!fromExtension && !nullOriginFromSameSite && input.origin !== undefined) {
		const parsedOrigin = parseOriginHeader(input.origin);
		if (parsedOrigin == null) {
			return {
				ok: false,
				statusCode: 403,
				code: "csrf_rejected",
				message: "Cross-site request forbidden",
			};
		}

		const isHttps = Boolean(input.isTls)
			|| firstCommaValue(input.forwardedProto)?.toLowerCase() === "https";
		if (isHttps && parsedOrigin.protocol !== "https:") {
			return {
				ok: false,
				statusCode: 403,
				code: "csrf_rejected",
				message: "Cross-site request forbidden",
			};
		}

		const expectedHost = normalizeHostForProtocol(input.host, parsedOrigin.protocol);
		const expectedForwardedHost = normalizeHostForProtocol(
			firstCommaValue(input.forwardedHost),
			parsedOrigin.protocol,
		);
		const hostMatches = (expectedHost !== null && parsedOrigin.host === expectedHost)
			|| (expectedForwardedHost !== null && parsedOrigin.host === expectedForwardedHost);

		if (!hostMatches) {
			return {
				ok: false,
				statusCode: 403,
				code: "csrf_rejected",
				message: "Cross-site request forbidden",
			};
		}
	}

	// 3. Content-Type defense in depth on `/api/**`: refuse HTML-form and
	//    `no-cors` safelisted media types so even a browser that omits `Origin`
	//    and `Sec-Fetch-Site` cannot submit a cross-site form post.
	if (isApiPath(lowerPath)) {
		const mediaType = parseMediaType(input.contentType);
		if (mediaType !== null && DISALLOWED_API_CONTENT_TYPES.has(mediaType)) {
			return {
				ok: false,
				statusCode: 415,
				code: "unsupported_media_type",
				message: "Send application/json",
			};
		}
	}

	return { ok: true };
}
