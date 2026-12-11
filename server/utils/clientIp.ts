// Trusted-proxy-aware client IP resolution.
//
// Rate limiting is the actual abuse boundary here (Turnstile is advisory — see
// integrations.ts), and it is keyed by client IP; the #117 violation log
// records the same IP. So the IP a request is attributed to must not be
// something the client can choose. H3's `getRequestIP(event, { xForwardedFor:
// true })` trusts `X-Forwarded-For` unconditionally, which lets a direct client
// pick its own rate-limit identity just by setting a header.
//
// This resolver believes a forwarded header only when the direct peer is a
// configured trusted proxy, and otherwise falls back to the socket peer. It
// lives in server/utils (Nitro auto-imports, server bundle only) so every
// endpoint calls the same `getClientIp(event)`.
//
// Configuration (both optional; a directly-exposed instance leaves them unset):
//   TRUSTED_PROXIES      — comma-separated list of proxy IPs / CIDRs and/or the
//                          preset names `loopback`, `linklocal`, `uniquelocal`,
//                          `private` (all three), or `*` / `all` (any peer).
//                          Unset ⇒ trust nothing, so forwarded headers are
//                          ignored and the socket peer is used. Write IPv4
//                          ranges in IPv4 notation (`10.0.0.0/8`); a mapped
//                          `::ffff:` range needs a prefix of 96 or more
//                          (`::ffff:10.0.0.0/104`). A shorter one matched every
//                          client before proxy-addr 2.0.8 (#214) and matches
//                          none of them now.
//   TRUSTED_PROXY_HEADER — the header carrying the client IP; defaults to
//                          `x-forwarded-for`. Set to a single-value provider
//                          header (e.g. `cf-connecting-ip`, `x-real-ip`) when
//                          behind a service that uses one. Only honoured once
//                          the direct peer is trusted.

import type { H3Event } from "h3";
import proxyaddr from "proxy-addr";
import ipaddr from "ipaddr.js";

type TrustFn = (addr: string, i: number) => boolean;

const UNKNOWN = "unknown";
const DEFAULT_HEADER = "x-forwarded-for";

// The compiled trust predicate is derived purely from TRUSTED_PROXIES, so it is
// memoized and only rebuilt when the variable changes (it never does at
// runtime, but this keeps the resolver a pure function of the environment).
let cachedRaw: string | undefined;
let cachedTrust: TrustFn | undefined;

function compileTrust(): TrustFn {
	const raw = process.env.TRUSTED_PROXIES ?? "";
	if (cachedTrust !== undefined && cachedRaw === raw) {
		return cachedTrust;
	}
	cachedRaw = raw;
	cachedTrust = buildTrust(raw);
	return cachedTrust;
}

function buildTrust(raw: string): TrustFn {
	const tokens = raw
		.split(",")
		.map((token) => token.trim())
		.filter((token) => token.length > 0);

	// Nothing configured: a directly-exposed instance must not believe any
	// forwarded header, so no peer is trusted.
	if (tokens.length === 0) {
		return () => false;
	}

	// `*` / `all`: trust exactly the nearest hop — the direct peer — whatever its
	// address, for a deployment where a load balancer of unknown or rotating IP
	// is the sole ingress (a cloud LB on a dynamic subnet). It deliberately does
	// NOT trust every hop: proxy-addr walks outward and returns the first
	// untrusted address, so trusting all of them would walk past the real client
	// to an attacker-supplied left-most `X-Forwarded-For` entry behind an
	// append-mode load balancer, handing the client back a chooseable rate-limit
	// identity. Trusting one hop reads only the address that load balancer
	// appended, which the client cannot forge.
	if (tokens.some((token) => token === "*" || token.toLowerCase() === "all")) {
		return (_addr, i) => i === 0;
	}

	// `private` expands to proxy-addr's three built-in presets, the common case
	// for a reverse proxy sharing a Docker/private network with the app.
	const subnets = tokens.flatMap((token) =>
		token.toLowerCase() === "private"
			? ["loopback", "linklocal", "uniquelocal"]
			: [token],
	);

	try {
		return proxyaddr.compile(subnets);
	} catch (error) {
		// A malformed list must fail safe (trust nothing) rather than crash the
		// request or, worse, trust everything.
		console.error("getClientIp: invalid TRUSTED_PROXIES, trusting no proxy", error);
		return () => false;
	}
}

// Canonicalize so the same client is always one key: IPv4-mapped IPv6
// (`::ffff:1.2.3.4`) collapses to its IPv4 form and IPv6 is compressed. Returns
// null for anything that is not a valid address.
function normalize(ip: string | undefined | null): string | null {
	if (!ip) {
		return null;
	}
	try {
		return ipaddr.process(ip).toString();
	} catch {
		return null;
	}
}

/**
 * The trusted client IP for `event`, normalized, or `"unknown"` when it cannot
 * be determined. Use this everywhere a client IP feeds a rate limit or the
 * security log — never `getRequestIP`, which trusts `X-Forwarded-For` blindly.
 */
export function getClientIp(event: H3Event): string {
	const req = event.node.req;
	const trust = compileTrust();
	// A blank value (the state `.env.example` ships) must read as unset, not as
	// an empty header name — otherwise the custom-header branch below would look
	// up `req.headers[""]`, find nothing, and attribute every request to the
	// proxy, collapsing all clients onto one rate-limit key.
	const configuredHeader = (process.env.TRUSTED_PROXY_HEADER ?? "").trim().toLowerCase();
	const header = configuredHeader.length > 0 ? configuredHeader : DEFAULT_HEADER;

	// A single-value provider header (Cloudflare's `cf-connecting-ip`, an
	// `x-real-ip` from nginx, ...) is authoritative only when the direct peer is
	// a trusted proxy; from an untrusted peer it is just as forgeable as XFF, so
	// we ignore it and attribute the request to the peer itself.
	if (header !== DEFAULT_HEADER) {
		const peer = normalize(req.socket?.remoteAddress);
		if (peer !== null && trust(peer, 0)) {
			return normalize(lastHeaderValue(req.headers[header])) ?? peer;
		}
		return peer ?? UNKNOWN;
	}

	// Default path: proxy-addr walks `X-Forwarded-For` right-to-left, believing a
	// hop only while every closer hop (including the socket peer) is trusted, and
	// returns the socket peer when the peer is not trusted — so a direct client's
	// forged header is ignored.
	return normalize(proxyaddr(req, trust)) ?? UNKNOWN;
}

/**
 * The right-most entry of a provider header. A single-value header should not
 * be a list, but Node joins repeated headers with ", " and a proxy that appends
 * rather than overwrites leaves the client's own copy in front of the value it
 * set (#286, SEC2-5). The trusted proxy is the nearest hop, so its entry is the
 * last one; everything before it is whatever the client chose to send.
 */
function lastHeaderValue(value: string | string[] | undefined): string | undefined {
	const single = Array.isArray(value) ? value.at(-1) : value;
	if (typeof single !== "string") {
		return undefined;
	}
	return single.split(",").at(-1)?.trim();
}
