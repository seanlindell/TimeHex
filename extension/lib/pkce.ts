/**
 * The extension's half of signing in (the server's half is
 * `IClientAuthorizationService`): an authorization code with PKCE (RFC 7636,
 * S256). The extension never sees a password, so it works for accounts that
 * sign in with Google or Apple and for any self-hosted server.
 *
 * 1. `createConnectRequest` makes a secret verifier and a random state, and
 *    the address of `/connect` on the server carrying the verifier's hash.
 * 2. The person approves there, signed in however they sign in; the page
 *    moves the tab to `/connect/done#code=…&state=…`.
 * 3. `readConnectResult` reads the code from that address (checking the
 *    state), and the extension trades code + verifier for an API key.
 */

/** How long a sign-in started in the extension stays open. */
export const CONNECT_REQUEST_LIFETIME_MS = 15 * 60 * 1000;

export type ConnectRequest = {
	server: string;
	verifier: string;
	state: string;
	clientName: string;
	createdAt: number;
};

function base64Url(bytes: Uint8Array): string {
	let binary = "";
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function randomToken(byteLength: number): string {
	const bytes = new Uint8Array(byteLength);
	crypto.getRandomValues(bytes);
	return base64Url(bytes);
}

export async function s256Challenge(verifier: string): Promise<string> {
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
	return base64Url(new Uint8Array(digest));
}

export function createConnectRequest(server: string, clientName: string, now = Date.now()): ConnectRequest {
	return {
		server,
		// 32 bytes → 43 characters, the shortest verifier RFC 7636 allows
		// and the one its example uses; the state is as unguessable.
		verifier: randomToken(32),
		state: randomToken(24),
		clientName,
		createdAt: now,
	};
}

export async function connectUrl(request: ConnectRequest): Promise<string> {
	const query = new URLSearchParams({
		challenge: await s256Challenge(request.verifier),
		state: request.state,
		client: request.clientName,
	});
	return `${request.server}/connect?${query.toString()}`;
}

/**
 * The code, when `address` is this request's `/connect/done` page carrying
 * this request's state; null for any other address. A page elsewhere, or one
 * answering another request, is ignored rather than trusted.
 */
export function readConnectResult(request: ConnectRequest, address: string | undefined): string | null {
	if (address == null) return null;
	let url: URL;
	try {
		url = new URL(address);
	} catch {
		return null;
	}

	const expected = new URL(`${request.server}/connect/done`);
	if (url.origin !== expected.origin || url.pathname.replace(/\/+$/, "") !== expected.pathname) return null;

	const fragment = new URLSearchParams(url.hash.replace(/^#/, ""));
	const code = fragment.get("code");
	if (fragment.get("state") !== request.state || code == null || !/^[A-Za-z0-9_-]{43}$/.test(code)) return null;
	return code;
}

/** What someone pasted from the "Enter a code" box: the bare code, or null. */
export function parsePastedCode(text: string): string | null {
	const trimmed = text.trim();
	return /^[A-Za-z0-9_-]{43}$/.test(trimmed) ? trimmed : null;
}

export function isConnectRequestLive(request: ConnectRequest | null, now = Date.now()): request is ConnectRequest {
	return request != null && now - request.createdAt < CONNECT_REQUEST_LIFETIME_MS;
}

/** "Firefox on macOS": names the API key, so the person can tell their devices apart in Settings. */
export function describeThisBrowser(userAgent: string, browserName: string): string {
	const platform = /iPhone/.test(userAgent)
		? "iPhone"
		: /iPad/.test(userAgent)
			? "iPad"
			: /Android/.test(userAgent)
				? "Android"
				: /Mac OS X|Macintosh/.test(userAgent)
					? "macOS"
					: /Windows/.test(userAgent)
						? "Windows"
						: /CrOS/.test(userAgent)
							? "ChromeOS"
							: /Linux/.test(userAgent)
								? "Linux"
								: null;
	const name = `TimeHex extension (${browserName}${platform == null ? "" : ` on ${platform}`})`;
	return name.slice(0, 100);
}

/** The browser's name, from its user agent; brand names first, since every one of them says "Chrome". */
export function browserNameFrom(userAgent: string): string {
	if (/Edg\//.test(userAgent)) return "Edge";
	if (/OPR\//.test(userAgent)) return "Opera";
	if (/Vivaldi\//.test(userAgent)) return "Vivaldi";
	if (/Firefox\//.test(userAgent)) return "Firefox";
	if (/Chrome\//.test(userAgent)) return "Chrome";
	if (/Safari\//.test(userAgent)) return "Safari";
	return "browser";
}
