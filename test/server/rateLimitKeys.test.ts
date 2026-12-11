import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { rateLimitIpKey, sha256Hex } from "~~/app/utils/server/rateLimitKeys";
import { hashOneTimeToken } from "~~/app/utils/server/repositories/oneTimeToken";

describe("rateLimitIpKey (#286, SEC-12)", () => {
	it.each([
		["2001:db8:1:2:3:4:5:6", "2001:db8:1:2::/64"],
		["2001:DB8:1:2::ffff", "2001:db8:1:2::/64"],
		["::1", "::/64"],
		["fe80::1", "fe80::/64"],
		["1.2.3.4", "1.2.3.4"],
		["::ffff:1.2.3.4", "1.2.3.4"],
		["unknown", "unknown"],
		["", ""],
	])("%s counts as %s", (ip, key) => {
		expect(rateLimitIpKey(ip)).toBe(key);
	});
});

describe("digests", () => {
	it("sha256Hex is the hex SHA-256 of the UTF-8 text", () => {
		expect(sha256Hex("é")).toBe(createHash("sha256").update(Buffer.from("é", "utf8")).digest("hex"));
		expect(sha256Hex("x".repeat(1000))).toMatch(/^[0-9a-f]{64}$/);
	});

	// Migration 0035 rewrites stored tokens with PostgreSQL's sha256 over the
	// same UTF-8 text; the integration suite checks the two agree.
	it("hashOneTimeToken is the hex SHA-256 of the token", () => {
		const token = "3b241101-e2bb-4255-8caf-4136c566a962";
		expect(hashOneTimeToken(token)).toBe(createHash("sha256").update(token).digest("hex"));
		expect(hashOneTimeToken(token)).not.toContain(token);
	});
});
