import type { H3Event } from "h3";
import { afterEach, expect, it, vi } from "vitest";
import { verifyTurnstileIfConfigured } from "~~/server/utils/integrations";

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

it("refuses verification when the provider fails and keeps provider credentials out of logs", async () => {
	const secret = "fake-turnstile-secret";
	const log = vi.spyOn(console, "error").mockImplementation(() => {});
	vi.stubGlobal("useRuntimeConfig", () => ({
		turnstile: { secretKey: secret },
		public: { turnstile: { siteKey: "fake-site-key" } },
	}));
	vi.stubGlobal("verifyTurnstileToken", vi.fn().mockRejectedValue(Object.assign(
		new Error(`Request failed: ${secret}`),
		{ statusCode: 503, options: { body: `secret=${secret}` } },
	)));

	const event = { context: {} } as H3Event;
	await expect(verifyTurnstileIfConfigured("test-token", event)).resolves.toBe(false);
	expect(log.mock.calls).toEqual([[{
		name: "Error",
		message: "Turnstile verification failed",
		code: 503,
		requestId: expect.any(String),
	}]]);
});

// #286 (SEC2-4): only an explicit `success: true` passes; any other reply
// from the provider, or one standing in for it, is a refusal.
it.each([
	["an empty object", {}],
	["a null body", null],
	["a truthy non-boolean", { success: "true" }],
	["an explicit failure", { success: false }],
])("fails closed when the provider answers with %s", async (_label, reply) => {
	vi.stubGlobal("useRuntimeConfig", () => ({
		turnstile: { secretKey: "fake-turnstile-secret" },
		public: { turnstile: { siteKey: "fake-site-key" } },
	}));
	const verify = vi.fn().mockResolvedValue(reply);
	vi.stubGlobal("verifyTurnstileToken", verify);

	const event = { context: {} } as H3Event;
	await expect(verifyTurnstileIfConfigured("test-token", event)).resolves.toBe(false);
	expect(verify).toHaveBeenCalledWith("test-token", event);
});

it("passes on an explicit success", async () => {
	vi.stubGlobal("useRuntimeConfig", () => ({
		turnstile: { secretKey: "fake-turnstile-secret" },
		public: { turnstile: { siteKey: "fake-site-key" } },
	}));
	vi.stubGlobal("verifyTurnstileToken", vi.fn().mockResolvedValue({ success: true }));

	await expect(verifyTurnstileIfConfigured("test-token", { context: {} } as H3Event)).resolves.toBe(true);
});
