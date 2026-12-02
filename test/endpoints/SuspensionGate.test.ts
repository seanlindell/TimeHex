import { beforeEach, describe, expect, it, vi } from "vitest";
import { appleAttemptCookieNames } from "~~/server/utils/appleLinkCookies";

// The three endpoints that authenticate with `requireUserSession` directly
// rather than through `authorizeRequest` — session-only by design, so the
// suspension gate has to be applied by hand and is easy to forget. These tests
// exist so that "suspension stops every request" stays true of them.
//
// Keep this list in step with `grep -rl requireUserSession server/api`: the
// Google one was added by a PR that landed while this branch was in review, and
// it was missed precisely because nothing failed when it wasn't gated.
//
// Note the real `assertAccountNotSuspended` is used, not a mock: the thing
// under test is whether these handlers actually call it.

const requireUserSession = vi.fn();
const sendRedirect = vi.fn((_event: unknown, location: string) => location);
const setCookie = vi.fn();
const deleteCookie = vi.fn();
const readBody = vi.fn();
const isGoogleOAuthConfigured = vi.fn(() => true);
const isAppleWebOAuthConfigured = vi.fn(() => true);

class MockHttpError extends Error {
	statusCode: number;
	data: unknown;

	constructor(input: { statusCode: number; statusMessage: string; data: unknown }) {
		super(input.statusMessage);
		this.statusCode = input.statusCode;
		this.data = input.data;
	}
}

vi.stubGlobal("defineEventHandler", (handler: unknown) => handler);
vi.stubGlobal("defineOAuthAppleEventHandler", (handlers: unknown) => handlers);
vi.stubGlobal("requireUserSession", requireUserSession);
vi.stubGlobal("sendRedirect", sendRedirect);
vi.stubGlobal("setCookie", setCookie);
vi.stubGlobal("readBody", readBody);
vi.stubGlobal("isGoogleOAuthConfigured", isGoogleOAuthConfigured);
vi.stubGlobal("isAppleWebOAuthConfigured", isAppleWebOAuthConfigured);
vi.stubGlobal("signupsEnabledByConfig", () => true);
vi.stubGlobal("getQuery", () => ({}));
vi.stubGlobal("getCookie", () => undefined);
vi.stubGlobal("deleteCookie", deleteCookie);
vi.stubGlobal("useRuntimeConfig", () => ({ session: { password: "runtime-config-secret-32-chars-!!" } }));
vi.stubGlobal("createError", (input: { statusCode: number; statusMessage: string; data: unknown }) => new MockHttpError(input));

const appleLinkHandler = (await import("~~/server/api/auth/applelink.get")).default as unknown as (
	event: unknown,
) => Promise<string>;
const appleStartHandler = (await import("~~/server/api/auth/applestart.get")).default as unknown as (
	event: unknown,
) => Promise<string>;
const newApiKeyHandler = (await import("~~/server/api/user/newApiKey.post")).default as unknown as (
	event: unknown,
) => Promise<{ Success: boolean }>;
const googleLinkHandler = (await import("~~/server/api/auth/googlelink.get")).default as unknown as (
	event: unknown,
) => Promise<string>;
const appleWebHandler = (await import("~~/server/api/auth/appleweb")).appleOAuthHandlers;

const appleAuthService = { createLinkToken: vi.fn() };
const apiKeyService = { createApiKey: vi.fn() };

function eventFor(suspendedUntil: number | null) {
	const userService = { getActiveSuspension: vi.fn().mockResolvedValue(suspendedUntil) };
	const services: Record<string, unknown> = { userService, appleAuthService, apiKeyService };

	return { context: { container: { resolve: (name: string) => services[name] } } };
}

describe("the suspension gate on session-only endpoints", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.stubGlobal("getQuery", () => ({}));
		vi.stubGlobal("getCookie", () => undefined);
		requireUserSession.mockResolvedValue({ user: { id: 7 } });
		readBody.mockResolvedValue({ name: "laptop", permission: "edit" });
		appleAuthService.createLinkToken.mockResolvedValue("signed-user-7");
		apiKeyService.createApiKey.mockResolvedValue({ Id: 1, Key: "k" });
	});

	it("passes the browser timezone through Apple's cross-site callback", async () => {
		vi.stubGlobal("getQuery", () => ({ timezone: "Europe/Kyiv" }));
		const findOrCreateAppleUser = vi.fn().mockResolvedValue({ Status: "signups_disabled" });
		const signinAppleAuthService = {
			createSigninToken: vi.fn().mockResolvedValue("signed-signin"),
			verifySigninToken: vi.fn().mockResolvedValue(true),
		};
		const event = {
			context: {
				container: {
					resolve: (name: string) => name === "appleAuthService"
						? signinAppleAuthService
						: { findOrCreateAppleUser },
				},
			},
		};

		expect(await appleStartHandler(event)).toBe("/api/auth/appleweb");
		expect(deleteCookie).toHaveBeenCalledWith(event, "apple_link", expect.objectContaining({
			path: "/api/auth/appleweb", secure: true, sameSite: "none",
		}));
		expect(setCookie).toHaveBeenCalledWith(event, "oauth_signup_timezone", "Europe/Kyiv", {
			path: "/api/auth/appleweb", secure: true, sameSite: "none", httpOnly: true, maxAge: 600,
		});

		readBody.mockResolvedValue({ state: "oauth-state-1" });
		const attemptCookies = appleAttemptCookieNames("oauth-state-1");
		vi.stubGlobal("getCookie", (_event: unknown, name: string) => {
			if (name === attemptCookies.timezone) return "Europe/Kyiv";
			if (name === attemptCookies.signin) return "signed-signin";
			return undefined;
		});
		await appleWebHandler.onSuccess(event as never, {
			user: undefined,
			payload: { sub: "apple-kyiv", email: "kyiv@example.com", email_verified: true },
		});
		expect(findOrCreateAppleUser).toHaveBeenCalledWith(expect.anything(), undefined, "Europe/Kyiv", true);
	});

	// Minting a key while suspended is the worst of the two: the key is dead on
	// arrival (authorizeRequest rejects it) but the account still gets a write.
	it("stops a suspended user minting an API key", async () => {
		const error = await newApiKeyHandler(eventFor(Date.now() + 60_000)).catch((e: MockHttpError) => e);

		expect(error).toBeInstanceOf(MockHttpError);
		expect((error as MockHttpError).statusCode).toBe(403);
		expect((error as MockHttpError).data).toMatchObject({ code: "account_suspended" });
		expect(apiKeyService.createApiKey).not.toHaveBeenCalled();
	});

	it("stops a suspended user starting a Google account link", async () => {
		const error = await googleLinkHandler(eventFor(Date.now() + 60_000)).catch((e: MockHttpError) => e);

		expect(error).toBeInstanceOf(MockHttpError);
		expect((error as MockHttpError).statusCode).toBe(403);
		expect(appleAuthService.createLinkToken).not.toHaveBeenCalled();
		expect(setCookie).not.toHaveBeenCalled();
	});

	it("stops a suspended user starting an Apple account link", async () => {
		const error = await appleLinkHandler(eventFor(Date.now() + 60_000)).catch((e: MockHttpError) => e);

		expect(error).toBeInstanceOf(MockHttpError);
		expect((error as MockHttpError).statusCode).toBe(403);
		expect(appleAuthService.createLinkToken).not.toHaveBeenCalled();
		expect(setCookie).not.toHaveBeenCalled();
	});

	it("lets an unsuspended user through all three", async () => {
		expect(await newApiKeyHandler(eventFor(null))).toMatchObject({ Success: true });
		expect(apiKeyService.createApiKey).toHaveBeenCalledWith(7, "laptop", "edit");

		await appleLinkHandler(eventFor(null));
		expect(appleAuthService.createLinkToken).toHaveBeenCalledWith(7, 300, undefined, expect.any(String));

		await googleLinkHandler(eventFor(null));
		expect(appleAuthService.createLinkToken).toHaveBeenCalledTimes(2);
	});

	// The link token is good for five minutes, so a suspension can land after the
	// flow started. Apple's callback is a cross-site form_post with no session
	// cookie, so unlike Google's callback there is no authorizeRequest here to
	// catch it -- the completion has to recheck by user id.
	describe("the Apple link callback, where the gate can go stale mid-flow", () => {
		const claims = { sub: "apple-sub-1", email: "s@example.com", email_verified: true };

		function callbackEventFor(suspendedUntil: number | null) {
			const userService = {
				getActiveSuspension: vi.fn().mockResolvedValue(suspendedUntil),
				tryLinkAppleAccount: vi.fn().mockResolvedValue("linked"),
			};
			const services: Record<string, unknown> = {
				userService,
				appleAuthService: {
					verifyLinkToken: vi.fn().mockResolvedValue(7),
					createPendingLinkToken: vi.fn().mockResolvedValue("pending-for-7"),
				},
			};

			return {
				event: { context: { container: { resolve: (name: string) => services[name] } } },
				userService,
			};
		}

		it("refuses to complete a link for an account suspended since it began", async () => {
			const attemptCookies = appleAttemptCookieNames("oauth-state-1");
			vi.stubGlobal("getCookie", (_e: unknown, name: string) => name === attemptCookies.link ? "link-token-for-7" : undefined);
			readBody.mockResolvedValue({ state: "oauth-state-1" });
			const { event, userService } = callbackEventFor(Date.now() + 60_000);

			const redirect = await appleWebHandler.onSuccess(event, { user: undefined, payload: claims });

			expect(userService.tryLinkAppleAccount).not.toHaveBeenCalled();
			expect(redirect).toContain("autherror");
		});

		// The link itself is made by /api/auth/applelinkfinish, which checks the
		// suspension again (test/endpoints/AuthTokens.test.ts).
		it("hands an unsuspended account on to the finish step", async () => {
			const attemptCookies = appleAttemptCookieNames("oauth-state-1");
			vi.stubGlobal("getCookie", (_e: unknown, name: string) => name === attemptCookies.link ? "link-token-for-7" : undefined);
			readBody.mockResolvedValue({ state: "oauth-state-1" });
			const { event, userService } = callbackEventFor(null);

			const redirect = await appleWebHandler.onSuccess(event, { user: undefined, payload: claims });

			expect(userService.tryLinkAppleAccount).not.toHaveBeenCalled();
			expect(redirect).toBe("/api/auth/applelinkfinish");
		});
	});
});
