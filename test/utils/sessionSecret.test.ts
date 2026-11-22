import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { sessionSecretMessage, sessionSecretProblem, sessionSecretsToCheck } from "~~/server/utils/sessionSecret";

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
		// A fixed block with 16 different characters, so only the repetition can refuse it.
		expect(sessionSecretProblem("q8Zr2mXc7LpW4tNb".repeat(2))).toBe("is one short sequence repeated, so it is not random");
		// A secret file's trailing newline does not hide the repetition.
		expect(sessionSecretProblem(`${"abcdefgh".repeat(4)}\n`)).toBe("is one short sequence repeated, so it is not random");
		// Cut short partway through the last copy: no more random.
		expect(sessionSecretProblem("abcdefgh".repeat(4) + "abc")).toBe("is one short sequence repeated, so it is not random");
	});

	it("measures the value sessions are sealed with, not a trimmed copy", () => {
		// 31 random characters and a space: 32 for the session library.
		expect(sessionSecretProblem(` ${randomBytes(24).toString("base64").slice(0, 31)}`)).toBeNull();
	});

	it("checks the session key the library will use, and the provider-link key when it differs", () => {
		const strong = randomBytes(32).toString("hex");
		const placeholder = "change-me-to-a-random-32+-char-string";

		// Set but empty wins over the runtime config, as in nuxt-auth-utils.
		expect(sessionSecretsToCheck({ NUXT_SESSION_PASSWORD: "" }, undefined, strong))
			.toEqual([{ name: "NUXT_SESSION_PASSWORD", value: "" }]);
		expect(sessionSecretsToCheck({}, "NUXT_", strong)).toEqual([{ name: "NUXT_SESSION_PASSWORD", value: strong }]);
		// A custom prefix: AppleAuthService still signs with NUXT_SESSION_PASSWORD.
		expect(sessionSecretsToCheck({ APP_SESSION_PASSWORD: strong, NUXT_SESSION_PASSWORD: placeholder }, "APP_", undefined))
			.toEqual([
				{ name: "APP_SESSION_PASSWORD", value: strong },
				{ name: "NUXT_SESSION_PASSWORD", value: placeholder },
			]);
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
