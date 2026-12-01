import { beforeEach, describe, expect, it, vi } from "vitest";

// Password reset start, native Apple linking and the web Apple link flow
// (hackathon 2026-11-30: DAT-3/ACC-2, SEC-3, SEC2-1). Cases carried over from
// the explore-data, explore-accounts, explore-security and explore-security2
// branches, plus the finish step the SEC2-1 fix adds. The real
// `authorizeRequest` runs; only the Nitro auto-imports are stubbed.

const requireUserSession = vi.fn();
const readBody = vi.fn();
const replaceUserSession = vi.fn();
const sendRedirect = vi.fn((_event: unknown, location: string) => location);
const setCookie = vi.fn();
const getCookie = vi.fn();
const deleteCookie = vi.fn();
const isAppleWebOAuthConfigured = vi.fn(() => true);

class MockHttpError extends Error {
	statusCode: number;
	data: unknown;
	constructor(input: { statusCode: number; statusMessage: string; data?: unknown }) {
		super(input.statusMessage);
		this.statusCode = input.statusCode;
		this.data = input.data;
	}
}

const clearHooks: Array<(_session: unknown, event: unknown) => void> = [];

vi.stubGlobal("defineEventHandler", (handler: unknown) => handler);
vi.stubGlobal("defineNitroPlugin", (plugin: () => void) => plugin);
vi.stubGlobal("sessionHooks", {
	hook: (name: string, fn: (_session: unknown, event: unknown) => void) => {
		if (name === "clear") clearHooks.push(fn);
	},
});
vi.stubGlobal("defineOAuthAppleEventHandler", (handlers: unknown) => handlers);
vi.stubGlobal("requireUserSession", requireUserSession);
vi.stubGlobal("readBody", readBody);
vi.stubGlobal("replaceUserSession", replaceUserSession);
vi.stubGlobal("sendRedirect", sendRedirect);
vi.stubGlobal("setCookie", setCookie);
vi.stubGlobal("getCookie", getCookie);
vi.stubGlobal("deleteCookie", deleteCookie);
vi.stubGlobal("getClientIp", () => "203.0.113.9");
vi.stubGlobal("isEmailDeliveryConfigured", () => true);
vi.stubGlobal("isAppleWebOAuthConfigured", isAppleWebOAuthConfigured);
vi.stubGlobal("signupsEnabledByConfig", () => true);
vi.stubGlobal("unverifiedAccountMessage", (await import("~~/server/utils/providerSignIn")).unverifiedAccountMessage);
vi.stubGlobal("createError", (input: { statusCode: number; statusMessage: string; data?: unknown }) => new MockHttpError(input));

type Result = { Success: boolean; Message: string; ResponseObject: unknown };
type Handler = (event: unknown) => Promise<Result>;
type RedirectHandler = (event: unknown) => Promise<string>;

const startResetPassword = (await import("~~/server/api/email/startResetPassword.post")).default as unknown as Handler;
const appleHandler = (await import("~~/server/api/auth/apple.post")).default as unknown as Handler;
const appleStartHandler = (await import("~~/server/api/auth/applestart.get")).default as unknown as RedirectHandler;
const appleLinkHandler = (await import("~~/server/api/auth/applelink.get")).default as unknown as RedirectHandler;
const appleLinkFinish = (await import("~~/server/api/auth/applelinkfinish.get")).default as unknown as RedirectHandler;
const appleLinkSignOutPlugin = (await import("~~/server/plugins/02.appleLinkSignOut")).default as unknown as () => void;
appleLinkSignOutPlugin();
const appleWebHandler = (await import("~~/server/api/auth/appleweb")).default as unknown as {
	onSuccess: (event: unknown, payload: { user?: unknown; payload: Record<string, unknown> }) => Promise<string>;
	onError: (event: unknown, error: unknown) => Promise<string>;
};

const allow = { Allowed: true, RetryAfterSeconds: 0 };
const notSignedIn = () => new MockHttpError({ statusCode: 401, statusMessage: "Unauthorized" });

function eventWith(services: Record<string, unknown>, headers: Record<string, string> = {}) {
	return {
		method: "POST",
		headers: new Headers(headers),
		context: { container: { resolve: (name: string) => services[name] } },
	};
}

beforeEach(() => {
	vi.clearAllMocks();
	getCookie.mockReturnValue(undefined);
	isAppleWebOAuthConfigured.mockReturnValue(true);
});

describe("POST /api/email/startResetPassword reads the account, not the session cookie's copy (DAT-3, ACC-2)", () => {
	let sendPasswordResetEmail: ReturnType<typeof vi.fn>;
	let getUserById: ReturnType<typeof vi.fn>;
	let services: Record<string, unknown>;

	beforeEach(() => {
		sendPasswordResetEmail = vi.fn().mockResolvedValue(true);
		getUserById = vi.fn().mockResolvedValue({ Id: 7, Email: "new@example.com", EmailVerified: true });
		services = {
			userService: { getActiveSuspension: vi.fn().mockResolvedValue(null), getUserById },
			rateLimitService: { consume: vi.fn().mockResolvedValue(allow) },
			passwordResetService: { sendPasswordResetEmail },
		};
	});

	it("sends the reset email once the address has been verified since the session signed in", async () => {
		requireUserSession.mockResolvedValue({ user: { id: 7, username: "sean", email: "new@example.com", emailVerified: false } });

		const result = await startResetPassword(eventWith(services));

		expect(result.Success).toBe(true);
		expect(sendPasswordResetEmail).toHaveBeenCalledWith("new@example.com");
	});

	it("sends the reset email to the account's current address, not the one the session was sealed with", async () => {
		requireUserSession.mockResolvedValue({ user: { id: 7, username: "sean", email: "old@example.com", emailVerified: true } });

		await startResetPassword(eventWith(services));

		expect(sendPasswordResetEmail).toHaveBeenCalledWith("new@example.com");
		expect(sendPasswordResetEmail).not.toHaveBeenCalledWith("old@example.com");
	});

	it("refuses when the account's current address is not verified, whatever the cookie says", async () => {
		requireUserSession.mockResolvedValue({ user: { id: 7, username: "sean", email: "old@example.com", emailVerified: true } });
		getUserById.mockResolvedValue({ Id: 7, Email: "new@example.com", EmailVerified: false });

		const result = await startResetPassword(eventWith(services));

		expect(result.Success).toBe(false);
		expect(sendPasswordResetEmail).not.toHaveBeenCalled();
	});
});

describe("POST /api/auth/apple links only for a browser session (SEC-3)", () => {
	let services: Record<string, unknown>;
	let tryLinkAppleAccount: ReturnType<typeof vi.fn>;
	let findOrCreateAppleUser: ReturnType<typeof vi.fn>;
	let createApiKey: ReturnType<typeof vi.fn>;

	beforeEach(() => {
		requireUserSession.mockRejectedValue(notSignedIn());
		tryLinkAppleAccount = vi.fn().mockResolvedValue("linked");
		findOrCreateAppleUser = vi.fn().mockResolvedValue({
			Status: "ok", UserId: 9, Username: "apple-user", Email: "a@privaterelay.appleid.com", EmailVerified: true,
		});
		createApiKey = vi.fn().mockResolvedValue({ Id: 1, Key: "device-key" });
		services = {
			rateLimitService: { consume: vi.fn().mockResolvedValue(allow) },
			apiKeyService: {
				authenticateApiKey: vi.fn().mockResolvedValue({
					id: 7, name: "victim", email: "victim@example.com", emailVerified: true, permission: "edit", suspendedUntil: null,
				}),
				createApiKey,
			},
			userService: { getActiveSuspension: vi.fn().mockResolvedValue(null), tryLinkAppleAccount, findOrCreateAppleUser },
			appleAuthService: {
				verifyIdentityToken: vi.fn().mockResolvedValue({
					AppleUserId: "someone-elses-apple-id", Email: "x@privaterelay.appleid.com", EmailVerified: true, IsPrivateEmail: true,
				}),
			},
		};
		readBody.mockResolvedValue({ identityToken: "identity-token", nonce: "raw-nonce", deviceName: "iPhone" });
	});

	it("does not link a provider identity to an account on the strength of an API key alone", async () => {
		const result = await appleHandler(eventWith(services, { Authorization: "an-edit-key" }));

		expect(tryLinkAppleAccount).not.toHaveBeenCalled();
		expect(findOrCreateAppleUser).not.toHaveBeenCalled();
		expect(createApiKey).not.toHaveBeenCalled();
		expect(result.Success).toBe(false);
	});

	it("refuses a read-only API key without falling through to sign-in", async () => {
		(services.apiKeyService as { authenticateApiKey: ReturnType<typeof vi.fn> }).authenticateApiKey.mockResolvedValue({
			id: 7, name: "victim", email: "victim@example.com", emailVerified: true, permission: "read_only", suspendedUntil: null,
		});

		const result = await appleHandler(eventWith(services, { Authorization: "a-readonly-key" }));

		expect(tryLinkAppleAccount).not.toHaveBeenCalled();
		expect(findOrCreateAppleUser).not.toHaveBeenCalled();
		expect(createApiKey).not.toHaveBeenCalled();
		expect(result.Success).toBe(false);
	});

	it("propagates suspension 403 for a suspended browser session instead of falling through to sign-in", async () => {
		requireUserSession.mockResolvedValue({ user: { id: 7, username: "sean", email: "s@example.com", emailVerified: true } });
		(services.userService as { getActiveSuspension: ReturnType<typeof vi.fn> }).getActiveSuspension.mockResolvedValue(Date.now() + 60_000);

		const error = await appleHandler(eventWith(services)).catch((err: unknown) => err);

		expect(error).toBeInstanceOf(MockHttpError);
		expect((error as MockHttpError).statusCode).toBe(403);
		expect(tryLinkAppleAccount).not.toHaveBeenCalled();
		expect(findOrCreateAppleUser).not.toHaveBeenCalled();
	});

	it("still signs in the native app, which calls it with no key", async () => {
		const result = await appleHandler(eventWith(services));

		expect(tryLinkAppleAccount).not.toHaveBeenCalled();
		expect(createApiKey).toHaveBeenCalledWith(9, "iPhone", "edit");
		expect(result.Success).toBe(true);
	});

	it("still links for a signed-in browser session", async () => {
		requireUserSession.mockResolvedValue({ user: { id: 7, username: "sean", email: "s@example.com", emailVerified: true } });

		const result = await appleHandler(eventWith(services));

		expect(tryLinkAppleAccount).toHaveBeenCalledWith(7, expect.objectContaining({ AppleUserId: "someone-elses-apple-id" }));
		expect(result.Success).toBe(true);
	});
});

describe("the web Apple link flow (SEC2-1)", () => {
	const claims = { sub: "apple-sub-1", email: "s@example.com", email_verified: true };
	const identity = { AppleUserId: "apple-sub-1", Email: "s@example.com", EmailVerified: true, IsPrivateEmail: false };

	function linkServices(overrides: { pendingUserId?: number; suspendedUntil?: number | null } = {}) {
		const userService = {
			getActiveSuspension: vi.fn().mockResolvedValue(overrides.suspendedUntil ?? null),
			tryLinkAppleAccount: vi.fn().mockResolvedValue("linked"),
			findOrCreateAppleUser: vi.fn(),
		};
		const appleAuthService = {
			createLinkToken: vi.fn().mockResolvedValue("link-token-for-7"),
			verifyLinkToken: vi.fn().mockResolvedValue(7),
			createPendingLinkToken: vi.fn().mockResolvedValue("pending-for-7"),
			verifyPendingLinkToken: vi.fn().mockResolvedValue({ UserId: overrides.pendingUserId ?? 7, Identity: identity }),
		};
		return { userService, appleAuthService, event: eventWith({ userService, appleAuthService }) };
	}

	it("clears the apple_link cookie when Apple OAuth fails in onError", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const { event } = linkServices();

		await appleWebHandler.onError(event, new Error("state mismatch"));

		expect(deleteCookie).toHaveBeenCalledWith(event, "apple_link", expect.objectContaining({ path: "/api/auth/appleweb", sameSite: "none", secure: true }));
	});

	it("clears the apple_link cookie even when Apple returns a payload without sub", async () => {
		getCookie.mockReturnValue("link-token-for-7");
		const { event } = linkServices();

		await appleWebHandler.onSuccess(event, { payload: {} });

		expect(deleteCookie).toHaveBeenCalledWith(event, "apple_link", expect.objectContaining({ path: "/api/auth/appleweb" }));
	});

	it("refuses to set the SameSite=None apple_link cookie when Apple web OAuth is not configured", async () => {
		requireUserSession.mockResolvedValue({ user: { id: 7 } });
		isAppleWebOAuthConfigured.mockReturnValue(false);
		const { event, appleAuthService } = linkServices();

		const location = await appleLinkHandler(event);

		expect(setCookie).not.toHaveBeenCalled();
		expect(appleAuthService.createLinkToken).not.toHaveBeenCalled();
		expect(location).toContain("autherror");
	});

	it("sets a five-minute apple_link cookie when the link starts", async () => {
		requireUserSession.mockResolvedValue({ user: { id: 7 } });
		const { event } = linkServices();

		await appleLinkHandler(event);

		expect(setCookie).toHaveBeenCalledWith(event, "apple_link", "link-token-for-7", expect.objectContaining({
			sameSite: "none", secure: true, httpOnly: true, path: "/api/auth/appleweb", maxAge: 300,
		}));
	});

	it("does not link on Apple's cross-site callback, and hands the identity to the same-site finish step", async () => {
		getCookie.mockReturnValue("link-token-for-7");
		const { event, userService, appleAuthService } = linkServices();

		const location = await appleWebHandler.onSuccess(event, { payload: claims });

		expect(userService.tryLinkAppleAccount).not.toHaveBeenCalled();
		expect(userService.findOrCreateAppleUser).not.toHaveBeenCalled();
		expect(appleAuthService.createPendingLinkToken).toHaveBeenCalledWith(7, identity);
		expect(setCookie).toHaveBeenCalledWith(event, "apple_link_pending", "pending-for-7", expect.objectContaining({
			sameSite: "lax", httpOnly: true, path: "/api/auth/applelinkfinish", maxAge: 120,
		}));
		expect(location).toBe("/api/auth/applelinkfinish");
	});

	it("finishes the link for the account that started it, still signed in", async () => {
		getCookie.mockReturnValue("pending-for-7");
		requireUserSession.mockResolvedValue({ user: { id: 7 } });
		const { event, userService } = linkServices();

		const location = await appleLinkFinish(event);

		expect(userService.tryLinkAppleAccount).toHaveBeenCalledWith(7, identity);
		expect(deleteCookie).toHaveBeenCalledWith(event, "apple_link_pending", expect.objectContaining({ path: "/api/auth/applelinkfinish" }));
		expect(location).toBe("/settings");
	});

	it("refuses when another account has signed in since the link started", async () => {
		getCookie.mockReturnValue("pending-for-7");
		requireUserSession.mockResolvedValue({ user: { id: 8 } });
		const { event, userService } = linkServices();

		const location = await appleLinkFinish(event);

		expect(userService.tryLinkAppleAccount).not.toHaveBeenCalled();
		expect(location).toContain("autherror");
	});

	it("refuses, and signs nobody in, when the browser has signed out since", async () => {
		getCookie.mockReturnValue("pending-for-7");
		requireUserSession.mockRejectedValue(notSignedIn());
		const { event, userService } = linkServices();

		const location = await appleLinkFinish(event);

		expect(userService.tryLinkAppleAccount).not.toHaveBeenCalled();
		expect(replaceUserSession).not.toHaveBeenCalled();
		expect(location).toContain("/login?error=");
	});

	it("refuses without a pending-link cookie", async () => {
		requireUserSession.mockResolvedValue({ user: { id: 7 } });
		const { event, userService, appleAuthService } = linkServices();

		const location = await appleLinkFinish(event);

		expect(appleAuthService.verifyPendingLinkToken).not.toHaveBeenCalled();
		expect(userService.tryLinkAppleAccount).not.toHaveBeenCalled();
		expect(location).toContain("autherror");
	});

	it("clears abandoned link cookies when starting a fresh Apple sign-in via /api/auth/applestart", async () => {
		const { event } = linkServices();

		const location = await appleStartHandler(event);

		expect(deleteCookie).toHaveBeenCalledWith(event, "apple_link", expect.objectContaining({ path: "/api/auth/appleweb", sameSite: "none", secure: true }));
		expect(deleteCookie).toHaveBeenCalledWith(event, "apple_link_pending", expect.objectContaining({ path: "/api/auth/applelinkfinish", sameSite: "lax", secure: true }));
		expect(location).toBe("/api/auth/appleweb");
	});

	it("still clears abandoned link cookies and redirects to login when Apple web OAuth is unconfigured on /api/auth/applestart", async () => {
		isAppleWebOAuthConfigured.mockReturnValue(false);
		const { event } = linkServices();

		const location = await appleStartHandler(event);

		expect(deleteCookie).toHaveBeenCalledWith(event, "apple_link", expect.objectContaining({ path: "/api/auth/appleweb", sameSite: "none", secure: true }));
		expect(deleteCookie).toHaveBeenCalledWith(event, "apple_link_pending", expect.objectContaining({ path: "/api/auth/applelinkfinish", sameSite: "lax", secure: true }));
		expect(location).toBe("/login?error=apple_oauth_failed");
	});

	it("clears both Apple link cookies when the session clears on sign-out", () => {
		const { event } = linkServices();

		expect(clearHooks).toHaveLength(1);
		clearHooks[0]!({}, event);

		expect(deleteCookie).toHaveBeenCalledWith(event, "apple_link", expect.objectContaining({ path: "/api/auth/appleweb", sameSite: "none", secure: true }));
		expect(deleteCookie).toHaveBeenCalledWith(event, "apple_link_pending", expect.objectContaining({ path: "/api/auth/applelinkfinish", sameSite: "lax", secure: true }));
	});

	it("refuses for an account suspended since the link started", async () => {
		getCookie.mockReturnValue("pending-for-7");
		requireUserSession.mockResolvedValue({ user: { id: 7 } });
		const { event, userService } = linkServices({ suspendedUntil: Date.now() + 60_000 });

		const location = await appleLinkFinish(event);

		expect(userService.tryLinkAppleAccount).not.toHaveBeenCalled();
		expect(location).toContain("suspended");
	});
});
