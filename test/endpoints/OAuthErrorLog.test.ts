import { afterEach, describe, expect, it, vi } from "vitest";

vi.stubGlobal("defineOAuthAppleEventHandler", (handlers: unknown) => handlers);
vi.stubGlobal("defineOAuthGoogleEventHandler", (handlers: unknown) => handlers);
vi.stubGlobal("deleteCookie", vi.fn());
vi.stubGlobal("sendRedirect", vi.fn());

type OAuthHandlers = { onError: (event: unknown, error: unknown) => Promise<unknown> };
const appleWebHandler = (await import("~~/server/api/auth/appleweb")).default as unknown as OAuthHandlers;
const googleHandler = (await import("~~/server/api/auth/google.get")).default as unknown as OAuthHandlers;

afterEach(() => vi.restoreAllMocks());

describe("SEC2-2: OAuth error logging does not dump upstream secrets", () => {
	it("redacts raw FetchError bodies containing OAuth secrets in appleweb onError", async () => {
		const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
		const upstreamError = Object.assign(new Error("Apple login failed"), {
			data: {
				options: {
					body: "client_secret=SENSITIVE_APPLE_JWT_SECRET&code=SENSITIVE_AUTH_CODE",
				},
			},
		});

		await appleWebHandler.onError({ context: {} }, upstreamError);

		expect(errorSpy).toHaveBeenCalledWith(expect.objectContaining({ requestId: expect.any(String) }));
		const serialized = errorSpy.mock.calls.map((args) => JSON.stringify(args)).join("\n");
		expect(serialized).not.toContain("SENSITIVE_APPLE_JWT_SECRET");
		expect(serialized).not.toContain("SENSITIVE_AUTH_CODE");
	});

	it("redacts raw FetchError bodies containing OAuth secrets in google onError", async () => {
		const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
		const upstreamError = Object.assign(new Error("Google login failed"), {
			data: {
				options: {
					headers: { Authorization: "Bearer SENSITIVE_GOOGLE_ACCESS_TOKEN" },
					body: "client_secret=SENSITIVE_GOOGLE_CLIENT_SECRET",
				},
			},
		});

		await googleHandler.onError({ context: {} }, upstreamError);

		expect(errorSpy).toHaveBeenCalledWith(expect.objectContaining({ requestId: expect.any(String) }));
		const serialized = errorSpy.mock.calls.map((args) => JSON.stringify(args)).join("\n");
		expect(serialized).not.toContain("SENSITIVE_GOOGLE_CLIENT_SECRET");
		expect(serialized).not.toContain("SENSITIVE_GOOGLE_ACCESS_TOKEN");
	});
});
