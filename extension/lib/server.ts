/**
 * Turning what someone types into the server address the extension talks to.
 * The rules follow the iOS app's (`ios/…/ServerAddress.swift`), so the same
 * text means the same server everywhere: a bare host gets `https://`, scheme
 * and host are lower-cased, a path is kept (a server mounted under
 * `/timehex` works), and query, fragment, credentials and trailing slashes
 * are dropped. Plain `http://` is accepted only for a host on the local
 * network, because the API key would otherwise cross the internet in clear.
 */

export const DEFAULT_SERVER = "https://timehex.net";

export class ServerAddressError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "ServerAddressError";
	}
}

/** The normalized base address, without a trailing slash. Throws `ServerAddressError`. */
export function normalizeServerAddress(input: string): string {
	const trimmed = input.trim();
	if (trimmed.length === 0) throw new ServerAddressError("Enter a server address.");

	const withScheme = trimmed.includes("://") ? trimmed : `https://${trimmed}`;
	let url: URL;
	try {
		url = new URL(withScheme);
	} catch {
		throw new ServerAddressError("That doesn't look like a server address.");
	}

	const scheme = url.protocol.replace(/:$/, "");
	if (scheme !== "https" && scheme !== "http") {
		throw new ServerAddressError(`TimeHex can't use ${scheme}:// addresses. Use https://.`);
	}
	if (url.hostname.length === 0 || /\s/.test(url.hostname)) {
		throw new ServerAddressError("That doesn't look like a server address.");
	}
	if (scheme === "http" && !isLocalNetworkHost(url.hostname)) {
		throw new ServerAddressError("Plain http:// only works for a server on your local network. Use https://.");
	}

	const path = url.pathname.replace(/\/+$/, "");
	return `${scheme}://${url.host.toLowerCase()}${path}`;
}

/** What the extension shows as "the server": the host and path, with `http://` spelled out. */
export function serverDisplayName(server: string): string {
	const url = new URL(server);
	const path = url.pathname === "/" ? "" : url.pathname;
	return `${url.protocol === "http:" ? "http://" : ""}${url.host}${path}`;
}

/**
 * Whether a host is on the local network: loopback, `.local`, an unqualified
 * name, or a private IPv4/IPv6 address. `URL` has already turned every IPv4
 * spelling (`0x7f.1`, `2130706433`) into a dotted quad, so only that form
 * needs checking.
 */
export function isLocalNetworkHost(hostname: string): boolean {
	const host = hostname.toLowerCase();
	if (host.startsWith("[") && host.endsWith("]")) return isLocalIPv6(host.slice(1, -1));
	if (host.includes(":")) return isLocalIPv6(host);
	if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) return isPrivateIPv4(host);
	if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) return true;
	return !host.includes(".");
}

function isPrivateIPv4(address: string): boolean {
	const parts = address.split(".").map(Number);
	if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
	const [a, b] = parts as [number, number, number, number];
	return a === 10
		|| a === 127
		|| (a === 172 && b >= 16 && b <= 31)
		|| (a === 192 && b === 168)
		|| (a === 169 && b === 254)
		|| (a === 100 && b >= 64 && b <= 127);
}

function isLocalIPv6(address: string): boolean {
	const host = address.toLowerCase();
	if (host === "::1") return true;
	const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(host);
	if (mapped) return isPrivateIPv4(mapped[1]!);
	// `URL` writes a mapped address in hex (`::ffff:a00:1`).
	const mappedHex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(host);
	if (mappedHex) {
		const high = Number.parseInt(mappedHex[1]!, 16);
		const low = Number.parseInt(mappedHex[2]!, 16);
		return isPrivateIPv4(`${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`);
	}
	const first = Number.parseInt(host.split(":")[0] || "0", 16);
	if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7
	if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10
	return false;
}
