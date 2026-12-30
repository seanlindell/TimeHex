/**
 * Where an OAuth client may ask for its authorization code to be sent
 * (`/oauth/authorize`). Three kinds, as RFC 8252 lists them:
 *
 * - `https:` — a hosted assistant (ChatGPT, Claude);
 * - `http:` on a loopback address — a command-line tool listening locally;
 * - an app's own scheme (`cursor://…`) — a desktop app.
 *
 * The approving page navigates to the address, so a scheme that runs or
 * displays content (`javascript:`, `data:`) must never get through.
 */
const FORBIDDEN_SCHEMES = new Set([
	"javascript:", "data:", "vbscript:", "blob:", "file:", "filesystem:", "about:", "view-source:", "ws:", "wss:", "ftp:", "mailto:", "tel:", "sms:", "intent:",
]);

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export const REDIRECT_URI_MAX_LENGTH = 2000;

function parse(value: unknown): URL | null {
	if (typeof value !== "string" || value.length === 0 || value.length > REDIRECT_URI_MAX_LENGTH) return null;
	// The URL parser drops control characters and trims spaces, so what was
	// checked would not be what is stored.
	// eslint-disable-next-line no-control-regex
	if (/[\u0000-\u0020\u007f]/.test(value)) return null;
	try {
		return new URL(value);
	} catch {
		return null;
	}
}

function isLoopback(url: URL): boolean {
	return url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname);
}

export function isAllowedRedirectUri(value: unknown): value is string {
	const url = parse(value);
	if (url == null || url.hash !== "" || (value as string).includes("#")) return false;
	if (url.username !== "" || url.password !== "") return false;
	if (url.protocol === "https:") return url.hostname !== "";
	if (url.protocol === "http:") return isLoopback(url);
	return !FORBIDDEN_SCHEMES.has(url.protocol);
}

/**
 * Whether `requested` is one of the client's registered addresses. Exact,
 * except that a loopback address may name any port: a command-line tool
 * listens on whichever one is free (RFC 8252 §7.3).
 */
export function matchesRegisteredRedirect(requested: string, registered: readonly string[]): boolean {
	if (!isAllowedRedirectUri(requested)) return false;
	if (registered.includes(requested)) return true;
	const url = new URL(requested);
	if (!isLoopback(url)) return false;
	return registered.some((candidate) => {
		const other = parse(candidate);
		return other != null && isLoopback(other)
			&& other.hostname === url.hostname && other.pathname === url.pathname && other.search === url.search;
	});
}

/** What the approving page calls the destination: a host name, or an app's scheme. */
export function redirectDestination(redirectUri: string): { Kind: "website" | "computer" | "app"; Name: string } {
	const url = new URL(redirectUri);
	if (url.protocol === "https:") return { Kind: "website", Name: url.host };
	if (isLoopback(url)) return { Kind: "computer", Name: url.hostname };
	return { Kind: "app", Name: url.protocol };
}
