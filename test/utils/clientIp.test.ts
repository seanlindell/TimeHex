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
