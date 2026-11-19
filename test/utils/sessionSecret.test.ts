import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { sessionSecretMessage, sessionSecretProblem } from "~~/server/utils/sessionSecret";

// Hackathon security review S5: the `.env.example` value is 38 characters, so
// it passed nuxt-auth-utils' only check, and every instance that copied it had
// forgeable sessions. The boot plugin refuses whatever this reports.
describe("session secret", () => {
	it("refuses the .env.example placeholder, and edits of it", () => {
		expect(sessionSecretProblem("change-me-to-a-random-32+-char-string")).toBe("is still the placeholder from .env.example");
		expect(sessionSecretProblem("  change-me-to-a-random-32+-char-string-2 ")).toBe("is still the placeholder from .env.example");
		expect(sessionSecretProblem("CHANGE_ME_please_with_a_long_enough_value_xyz")).toBe("is still the placeholder from .env.example");
	});

	it("refuses a missing, short or patterned secret", () => {
		expect(sessionSecretProblem(undefined)).toBe("is not set");
		expect(sessionSecretProblem("   ")).toBe("is not set");
		expect(sessionSecretProblem("a1b2c3d4e5f6g7h8i9j0")).toBe("is shorter than 32 characters");
		expect(sessionSecretProblem("a".repeat(64))).toMatch(/fewer than 8 different characters/);
		expect(sessionSecretProblem("12".repeat(32))).toMatch(/fewer than 8 different characters/);
		expect(sessionSecretProblem("abcdefgh".repeat(4))).toBe("is one short sequence repeated, so it is not random");
		expect(sessionSecretProblem(randomBytes(8).toString("hex").repeat(2))).toBe("is one short sequence repeated, so it is not random");
	});

	it("explains a value the runtime config parsed as something other than text", () => {
		expect(sessionSecretProblem(123456789)).toMatch(/^is not text \(the configuration read it as a number\)/);
		expect(sessionSecretProblem(true)).toMatch(/read it as a boolean/);
		expect(sessionSecretProblem(null)).toBe("is not set");
	});

	it("accepts the values the docs and the test setups generate", () => {
		expect(sessionSecretProblem(randomBytes(32).toString("base64"))).toBeNull();
		expect(sessionSecretProblem(randomBytes(32).toString("hex"))).toBeNull();
		expect(sessionSecretProblem(randomBytes(16).toString("hex"))).toBeNull();
	});

	it("names the variable and the fix in its message", () => {
		const message = sessionSecretMessage("is not set");

		expect(message).toContain("NUXT_SESSION_PASSWORD is not set.");
		expect(message).toContain("openssl rand -base64 32");
	});
});
