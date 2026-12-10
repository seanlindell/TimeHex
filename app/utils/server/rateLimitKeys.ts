import { createHash } from "node:crypto";
import ipaddr from "ipaddr.js";

/**
 * The address a rate limit counts against (#286, SEC-12). An IPv4 address is
 * itself. An IPv6 address is its /64: one subscriber, or one cloud host, is
 * routinely handed a whole /64, so counting each of its 2^64 addresses on its
 * own would give that client an unlimited budget. Anything that is not an
 * address (`"unknown"`) is returned as it is.
 */
export function rateLimitIpKey(ip: string): string {
	let parsed: ipaddr.IPv4 | ipaddr.IPv6;
	try {
		parsed = ipaddr.process(ip);
	} catch {
		return ip;
	}
	if (parsed.kind() === "ipv4") {
		return parsed.toString();
	}
	const parts = (parsed as ipaddr.IPv6).parts.slice(0, 4).concat([0, 0, 0, 0]);
	return `${new ipaddr.IPv6(parts).toString()}/64`;
}

/** A fixed-length (64 hex characters) SHA-256 digest of `value`. */
export function sha256Hex(value: string): string {
	return createHash("sha256").update(value, "utf8").digest("hex");
}
