import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
	LOGIN_ERROR_MESSAGES,
	SETTINGS_AUTH_ERROR_MESSAGES,
	resolveLoginError,
	resolveSettingsAuthError,
} from "~~/shared/utils/authErrorMessages";

describe("authErrorMessages (SEC2-11)", () => {
	it("maps known login and settings error codes to static messages", () => {
		for (const [code, expected] of Object.entries(LOGIN_ERROR_MESSAGES)) {
			expect(resolveLoginError(code)).toBe(expected);
		}
		for (const [code, expected] of Object.entries(SETTINGS_AUTH_ERROR_MESSAGES)) {
			expect(resolveSettingsAuthError(code)).toBe(expected);
		}
	});

	it("ignores unknown, spoofed, non-string, and prototype-property values", () => {
		for (const bad of [
			"Your account has been compromised, call 555-0100",
			"",
			undefined,
			null,
			["apple_oauth_failed"],
			"toString",
			"constructor",
			"__proto__",
		]) {
			expect(resolveLoginError(bad)).toBeNull();
			expect(resolveSettingsAuthError(bad)).toBeNull();
		}
	});

	it("covers every ?error= and ?autherror= redirect emitted by server/api/auth", () => {
		const authDir = resolve(__dirname, "../../server/api/auth");
		const files = readdirSync(authDir).filter((name) => name.endsWith(".ts"));

		const loginCodes = new Set<string>();
		const settingsCodes = new Set<string>();

		for (const file of files) {
			const source = readFileSync(resolve(authDir, file), "utf8");
			for (const match of source.matchAll(/\/login\?error=([A-Za-z0-9_]+)/g)) {
				loginCodes.add(match[1]!);
			}
			for (const match of source.matchAll(/\/settings\?autherror=([A-Za-z0-9_]+)/g)) {
				settingsCodes.add(match[1]!);
			}
			// No auth route should interpolate raw text or encodeURIComponent into
			// ?error= or ?autherror=.
			expect(source, `${file} should not encode raw text into ?error=`).not.toMatch(/\/login\?error=\$\{encodeURIComponent/);
			expect(source, `${file} should not encode raw text into ?autherror=`).not.toMatch(/\/settings\?autherror=\$\{encodeURIComponent/);
		}

		expect(loginCodes.size).toBeGreaterThan(0);
		expect(settingsCodes.size).toBeGreaterThan(0);

		for (const code of loginCodes) {
			expect(resolveLoginError(code), `missing LOGIN_ERROR_MESSAGES entry for "${code}"`).not.toBeNull();
		}
		for (const code of settingsCodes) {
			expect(resolveSettingsAuthError(code), `missing SETTINGS_AUTH_ERROR_MESSAGES entry for "${code}"`).not.toBeNull();
		}
	});
});
