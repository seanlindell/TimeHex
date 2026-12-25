import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emailConfigProblems, getAppUrl, getEmailFrom, isEmailConfigured } from "~~/shared/server/emailConfig";

describe("email configuration", () => {
	beforeEach(() => {
		vi.stubEnv("NODE_ENV", "production");
		vi.stubEnv("RESEND_API_KEY", "re_test_key");
		vi.stubEnv("APP_URL", "");
		vi.stubEnv("EMAIL_FROM", "");
	});

	afterEach(() => vi.unstubAllEnvs());

	it("defaults to the hosted instance, without a warning", () => {
		expect(getAppUrl()).toBe("https://timehex.net");
		expect(getEmailFrom()).toBe("TimeHex <timehex@notifications.timehex.net>");
		expect(isEmailConfigured()).toBe(true);
		expect(emailConfigProblems()).toEqual([]);
	});

	it("defaults to localhost in development, unless APP_URL is set", () => {
		vi.stubEnv("NODE_ENV", "development");
		expect(getAppUrl()).toBe("https://localhost:3000");
		vi.stubEnv("APP_URL", "http://localhost:3100");
		expect(getAppUrl()).toBe("http://localhost:3100");
	});

	it.each([
		["https://time.example.org", "https://time.example.org"],
		["  https://time.example.org/  ", "https://time.example.org"],
		["http://192.168.1.5:3000/", "http://192.168.1.5:3000"],
		["https://example.org/time/", "https://example.org/time"],
		["https://time.example.org/?a=b#c", "https://time.example.org"],
	])("reads APP_URL %j as %s", (value, expected) => {
		vi.stubEnv("APP_URL", value);
		expect(getAppUrl()).toBe(expected);
	});

	it.each(["time.example.org", "localhost:3000", "/time", "ftp://example.org"])(
		"switches email off for the unusable APP_URL %j, and says so",
		(value) => {
			vi.stubEnv("APP_URL", value);
			expect(getAppUrl()).toBeNull();
			expect(isEmailConfigured()).toBe(false);
			expect(emailConfigProblems()).toEqual([expect.stringContaining("APP_URL is not an absolute")]);
		},
	);

	it("warns when only one of the two is set", () => {
		vi.stubEnv("APP_URL", "https://time.example.org");
		expect(emailConfigProblems()).toEqual([expect.stringContaining("EMAIL_FROM is not")]);
		vi.stubEnv("EMAIL_FROM", "TimeHex <time@example.org>");
		expect(emailConfigProblems()).toEqual([]);
		vi.stubEnv("APP_URL", "");
		expect(emailConfigProblems()).toEqual([expect.stringContaining("APP_URL is not")]);
	});

	it("is off, and silent, without a Resend key", () => {
		vi.stubEnv("RESEND_API_KEY", " ");
		vi.stubEnv("APP_URL", "nonsense");
		expect(isEmailConfigured()).toBe(false);
		expect(emailConfigProblems()).toEqual([]);
	});
});
