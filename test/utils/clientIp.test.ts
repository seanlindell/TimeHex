import { describe, it, expect, afterEach } from "vitest";
import type { H3Event } from "h3";
import { getClientIp } from "~~/server/utils/clientIp";

// getClientIp reads only `event.node.req.socket.remoteAddress` and
// `event.node.req.headers`, so a minimal stand-in is enough — no H3 internals.
function makeEvent(peer: string | undefined, headers: Record<string, string | string[]> = {}): H3Event {
	return {
		node: { req: { socket: { remoteAddress: peer }, headers: headers } },
	} as unknown as H3Event;
}

// Restore the two env vars after every case so tests don't leak trust config
// into each other (the resolver memoizes on the raw value, keyed by it, so a
// change is always picked up).
const originalTrustedProxies = process.env.TRUSTED_PROXIES;
const originalTrustedHeader = process.env.TRUSTED_PROXY_HEADER;

function setTrust(proxies?: string, header?: string): void {
	if (proxies === undefined) delete process.env.TRUSTED_PROXIES;
	else process.env.TRUSTED_PROXIES = proxies;
	if (header === undefined) delete process.env.TRUSTED_PROXY_HEADER;
	else process.env.TRUSTED_PROXY_HEADER = header;
}

afterEach(() => {
	setTrust(originalTrustedProxies, originalTrustedHeader);
});

describe("getClientIp", () => {
	describe("no trusted proxies (direct deployment, the default)", () => {
		it("ignores a forged X-Forwarded-For and uses the socket peer", () => {
			setTrust(undefined);
			const event = makeEvent("203.0.113.7", { "x-forwarded-for": "1.1.1.1" });
			expect(getClientIp(event)).toBe("203.0.113.7");
		});

		it("returns 'unknown' when the socket has no address", () => {
			setTrust(undefined);
			expect(getClientIp(makeEvent(undefined))).toBe("unknown");
		});
	});

	describe("configured trusted proxy", () => {
		it("returns the real client IP from X-Forwarded-For when the peer is trusted", () => {
			setTrust("203.0.113.7");
			const event = makeEvent("203.0.113.7", { "x-forwarded-for": "198.51.100.23" });
			expect(getClientIp(event)).toBe("198.51.100.23");
		});

		it("walks a multi-hop chain, skipping every trusted proxy", () => {
			setTrust("203.0.113.7,203.0.113.8");
			// Client → proxy2 (.8) → proxy1 (.7, the peer). XFF lists them left→right.
			const event = makeEvent("203.0.113.7", { "x-forwarded-for": "198.51.100.23, 203.0.113.8" });
			expect(getClientIp(event)).toBe("198.51.100.23");
		});

		it("ignores the forwarded header when the peer is not trusted", () => {
			setTrust("203.0.113.99");
			const event = makeEvent("203.0.113.7", { "x-forwarded-for": "1.1.1.1" });
			expect(getClientIp(event)).toBe("203.0.113.7");
		});

		it("falls back to 'unknown' on a malformed forwarded value", () => {
			setTrust("203.0.113.7");
			const event = makeEvent("203.0.113.7", { "x-forwarded-for": "not-an-ip" });
			expect(getClientIp(event)).toBe("unknown");
		});
	});

	describe("preset trust lists", () => {
		it("trusts a Docker/private-network gateway via `uniquelocal`", () => {
			setTrust("uniquelocal");
			const event = makeEvent("172.18.0.1", { "x-forwarded-for": "198.51.100.23" });
			expect(getClientIp(event)).toBe("198.51.100.23");
		});

		it("expands `private` to include loopback", () => {
			setTrust("private");
			const event = makeEvent("127.0.0.1", { "x-forwarded-for": "198.51.100.23" });
			expect(getClientIp(event)).toBe("198.51.100.23");
		});

		it("trusts the nearest hop with `*`", () => {
			setTrust("*");
			const event = makeEvent("203.0.113.7", { "x-forwarded-for": "198.51.100.23" });
			expect(getClientIp(event)).toBe("198.51.100.23");
		});

		it("with `*`, reads only the hop the proxy appended, ignoring a forged earlier XFF entry", () => {
			// Append-mode load balancer: the client's forged value is left-most and
			// the LB appends the real client after it. `*` must not walk past the
			// appended real client to the attacker-controlled entry.
			setTrust("*");
			const event = makeEvent("10.0.0.1", { "x-forwarded-for": "9.9.9.9, 198.51.100.23" });
			expect(getClientIp(event)).toBe("198.51.100.23");
		});

		it("fails safe (trusts nothing) on a malformed trust list", () => {
			setTrust("not-an-ip");
			const event = makeEvent("203.0.113.7", { "x-forwarded-for": "1.1.1.1" });
			expect(getClientIp(event)).toBe("203.0.113.7");
		});
	});

	describe("IPv4 / IPv6 normalization", () => {
		it("returns an IPv4 address unchanged", () => {
			setTrust(undefined);
			expect(getClientIp(makeEvent("203.0.113.7"))).toBe("203.0.113.7");
		});

		it("compresses an IPv6 address", () => {
			setTrust(undefined);
			expect(getClientIp(makeEvent("2001:0db8:0000:0000:0000:0000:0000:0001"))).toBe("2001:db8::1");
		});

		it("collapses an IPv4-mapped IPv6 peer to its IPv4 form", () => {
			setTrust(undefined);
			expect(getClientIp(makeEvent("::ffff:203.0.113.7"))).toBe("203.0.113.7");
		});

		it("resolves an IPv6 client through a trusted proxy", () => {
			setTrust("203.0.113.7");
			const event = makeEvent("203.0.113.7", { "x-forwarded-for": "2001:db8::1" });
			expect(getClientIp(event)).toBe("2001:db8::1");
		});
	});

	// A dual-stack listener (Node's default when it binds `::`) reports an IPv4
	// peer as `::ffff:a.b.c.d`, so this is the form the trust check usually sees
	// in production, not an edge case. proxy-addr below 2.0.8 (#214,
	// GHSA-jqcg-44mw-7w3h) let such an address match an IPv6 trust subnet with
	// zero leading bits — `::ffff:10.0.0.0/8` written with an IPv4-length
	// prefix, or `::/1` — which then trusted every client as a proxy and handed
	// it whatever rate-limit identity it put in X-Forwarded-For.
	describe("IPv4-mapped IPv6 peer with TRUSTED_PROXIES set", () => {
		it("honours X-Forwarded-For from a mapped peer that is a trusted IPv4 proxy", () => {
			setTrust("10.0.0.1");
			const event = makeEvent("::ffff:10.0.0.1", { "x-forwarded-for": "198.51.100.23" });
			expect(getClientIp(event)).toBe("198.51.100.23");
		});

		it("honours a mapped peer inside a correctly written mapped subnet", () => {
			// `/104` is `10.0.0.0/8` in mapped notation: 96 bits of `::ffff:` marker
			// plus the 8-bit IPv4 prefix.
			setTrust("::ffff:10.0.0.0/104");
			const event = makeEvent("::ffff:10.0.0.1", { "x-forwarded-for": "198.51.100.23" });
			expect(getClientIp(event)).toBe("198.51.100.23");
		});

		it("walks past a mapped trusted hop inside X-Forwarded-For", () => {
			setTrust("10.0.0.0/8");
			// Client → proxy2 (10.0.0.2, logged mapped by a dual-stack proxy1) →
			// proxy1 (the peer).
			const event = makeEvent("::ffff:10.0.0.1", { "x-forwarded-for": "198.51.100.23, ::ffff:10.0.0.2" });
			expect(getClientIp(event)).toBe("198.51.100.23");
		});

		it("ignores a forged X-Forwarded-For from an untrusted mapped peer", () => {
			setTrust("10.0.0.1");
			const event = makeEvent("::ffff:203.0.113.7", { "x-forwarded-for": "1.1.1.1" });
			expect(getClientIp(event)).toBe("203.0.113.7");
		});

		it("does not let a mapped subnet with an IPv4-length prefix trust every client", () => {
			// The advisory's case: meant as 10.0.0.0/8, but `/8` on an IPv6 address
			// keeps only eight zero bits, which every IPv4 address shares once
			// mapped. 2.0.7 trusted the attacker here and returned 1.1.1.1.
			setTrust("::ffff:10.0.0.0/8");
			const event = makeEvent("::ffff:203.0.113.7", { "x-forwarded-for": "1.1.1.1" });
			expect(getClientIp(event)).toBe("203.0.113.7");
		});

		it("does not let an IPv6 subnet with zero leading bits match a mapped peer", () => {
			setTrust("::/1");
			const event = makeEvent("::ffff:203.0.113.7", { "x-forwarded-for": "1.1.1.1" });
			expect(getClientIp(event)).toBe("203.0.113.7");
		});

		it("does not trust a plain IPv4 peer through a short-prefix mapped subnet either", () => {
			setTrust("::ffff:10.0.0.0/8");
			const event = makeEvent("203.0.113.7", { "x-forwarded-for": "1.1.1.1" });
			expect(getClientIp(event)).toBe("203.0.113.7");
		});

		it("applies the same trust check to a provider header from a mapped peer", () => {
			setTrust("::ffff:10.0.0.0/8", "cf-connecting-ip");
			const forged = makeEvent("::ffff:203.0.113.7", { "cf-connecting-ip": "1.1.1.1" });
			expect(getClientIp(forged)).toBe("203.0.113.7");

			setTrust("10.0.0.1", "cf-connecting-ip");
			const trusted = makeEvent("::ffff:10.0.0.1", { "cf-connecting-ip": "198.51.100.23" });
			expect(getClientIp(trusted)).toBe("198.51.100.23");
		});
	});

	describe("provider header (TRUSTED_PROXY_HEADER)", () => {
		it("honours a single-value provider header when the peer is trusted", () => {
			setTrust("203.0.113.7", "cf-connecting-ip");
			const event = makeEvent("203.0.113.7", {
				"cf-connecting-ip": "198.51.100.23",
				"x-forwarded-for": "1.1.1.1",
			});
			expect(getClientIp(event)).toBe("198.51.100.23");
		});

		it("ignores the provider header from an untrusted peer", () => {
			setTrust("203.0.113.99", "cf-connecting-ip");
			const event = makeEvent("203.0.113.7", { "cf-connecting-ip": "198.51.100.23" });
			expect(getClientIp(event)).toBe("203.0.113.7");
		});

		it("falls back to the trusted peer when the provider header is missing", () => {
			setTrust("203.0.113.7", "cf-connecting-ip");
			const event = makeEvent("203.0.113.7", {});
			expect(getClientIp(event)).toBe("203.0.113.7");
		});

		// #286 (SEC2-5): a proxy that appends to the header leaves the client's
		// forged copy in front; only the right-most entry came from the proxy.
		it("takes the right-most entry of a comma-joined provider header", () => {
			setTrust("203.0.113.7", "x-real-ip");
			const event = makeEvent("203.0.113.7", { "x-real-ip": "9.9.9.9, 198.51.100.23" });
			expect(getClientIp(event)).toBe("198.51.100.23");
		});

		it("takes the last copy of a repeated provider header", () => {
			setTrust("203.0.113.7", "x-real-ip");
			const event = makeEvent("203.0.113.7", { "x-real-ip": ["9.9.9.9", "198.51.100.23"] });
			expect(getClientIp(event)).toBe("198.51.100.23");
		});

		it("treats a blank TRUSTED_PROXY_HEADER as the default (the .env.example state)", () => {
			// `.env.example` ships TRUSTED_PROXY_HEADER="", which is present-but-empty,
			// not unset. It must still resolve the real client from X-Forwarded-For
			// rather than attributing every request to the proxy peer.
			setTrust("203.0.113.7", "");
			const event = makeEvent("203.0.113.7", { "x-forwarded-for": "198.51.100.23" });
			expect(getClientIp(event)).toBe("198.51.100.23");
		});
	});
});
