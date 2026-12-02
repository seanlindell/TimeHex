import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InvalidAccountDeletionTokenError } from "~~/app/utils/server/services/interfaces/IUserService";
import { AppleAuthService } from "~~/app/utils/server/services/AppleAuthService";

// Password reset start, native Apple linking and the web Apple link flow
// (hackathon 2026-11-30: DAT-3/ACC-2, SEC-3, SEC2-1). Cases carried over from
// the explore-data, explore-accounts, explore-security and explore-security2
// branches, plus the finish step the SEC2-1 fix adds. The real
// `authorizeRequest` runs; only the Nitro auto-imports are stubbed.

const requireUserSession = vi.fn();
const clearUserSession = vi.fn();
const verifyPassword = vi.fn();
const readBody = vi.fn();
const replaceUserSession = vi.fn();
const sendRedirect = vi.fn((_event: unknown, location: string) => location);
const setCookie = vi.fn();
const getCookie = vi.fn();
const deleteCookie = vi.fn();
const isAppleWebOAuthConfigured = vi.fn(() => true);
const oauthAdapterMock = vi.fn(async () => "/oauth-adapter-invoked");
const RUNTIME_SESSION_SECRET = "runtime-config-session-secret-32!!";
const runtimeConfig = {
	session: {
		password: RUNTIME_SESSION_SECRET,
	},
	oauth: {
		apple: {
			teamId: "TEAM123",
			keyId: "KEY123",
			privateKey: "PRIVATE_KEY",
			clientId: "net.timehex.web",
			redirectURL: "https://timehex.net/api/auth/appleweb",
		},
	},
};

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
vi.stubGlobal("defineOAuthAppleEventHandler", () => oauthAdapterMock);
vi.stubGlobal("requireUserSession", requireUserSession);
vi.stubGlobal("clearUserSession", clearUserSession);
vi.stubGlobal("verifyPassword", verifyPassword);
vi.stubGlobal("readBody", readBody);
vi.stubGlobal("replaceUserSession", replaceUserSession);
vi.stubGlobal("sendRedirect", sendRedirect);
vi.stubGlobal("setCookie", setCookie);
vi.stubGlobal("getCookie", getCookie);
vi.stubGlobal("deleteCookie", deleteCookie);
vi.stubGlobal("getQuery", () => ({}));
vi.stubGlobal("getRequestHeader", (event: { headers?: Headers }, name: string) => event.headers?.get(name) ?? undefined);
vi.stubGlobal("getRequestURL", () => new URL("https://timehex.net/api/auth/appleweb"));
vi.stubGlobal("useRuntimeConfig", () => runtimeConfig);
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
const deleteAccountHandler = (await import("~~/server/api/user/deleteAccount.post")).default as unknown as Handler;
const appleHandler = (await import("~~/server/api/auth/apple.post")).default as unknown as Handler;
const appleStartHandler = (await import("~~/server/api/auth/applestart.get")).default as unknown as RedirectHandler;
const appleLinkHandler = (await import("~~/server/api/auth/applelink.get")).default as unknown as RedirectHandler;
const appleLinkFinish = (await import("~~/server/api/auth/applelinkfinish.get")).default as unknown as RedirectHandler;
const appleLinkSignOutPlugin = (await import("~~/server/plugins/02.appleLinkSignOut")).default as unknown as () => void;
appleLinkSignOutPlugin();
const appleWebModule = await import("~~/server/api/auth/appleweb");
const appleWebEntryHandler = appleWebModule.default as unknown as RedirectHandler;
const appleWebHandler = appleWebModule.appleOAuthHandlers;

const allow = { Allowed: true, RetryAfterSeconds: 0 };
const notSignedIn = () => new MockHttpError({ statusCode: 401, statusMessage: "Unauthorized" });

function eventWith(services: Record<string, unknown>, headers: Record<string, string> = {}, method: string = "POST") {
	return {
		method,
		headers: new Headers(headers),
		context: { container: { resolve: (name: string) => services[name] } },
	};
}

beforeEach(() => {
	vi.clearAllMocks();
	// Isolate from any NUXT_SESSION_PASSWORD exported in the host shell so
	// runtimeConfig.session.password fixture assertions are deterministic.
	vi.stubEnv("NUXT_SESSION_PASSWORD", undefined);
	getCookie.mockReturnValue(undefined);
	isAppleWebOAuthConfigured.mockReturnValue(true);
});

afterEach(() => {
	vi.unstubAllEnvs();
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
			findOrCreateAppleUser: vi.fn().mockResolvedValue({
				Status: "ok", UserId: 9, Username: "apple-user", Email: "a@example.com", EmailVerified: true,
			}),
		};
		const appleAuthService = {
			createLinkToken: vi.fn().mockResolvedValue("link-token-for-7"),
			verifyLinkToken: vi.fn().mockResolvedValue(7),
			createSigninToken: vi.fn().mockResolvedValue("signin-token"),
			verifySigninToken: vi.fn().mockResolvedValue(true),
			createPendingLinkToken: vi.fn().mockResolvedValue("pending-for-7"),
			verifyPendingLinkToken: vi.fn().mockResolvedValue({ UserId: overrides.pendingUserId ?? 7, Identity: identity }),
		};
		return { userService, appleAuthService, event: eventWith({ userService, appleAuthService }) };
	}

	function cookies(map: Record<string, string | undefined>) {
		getCookie.mockImplementation((_event: unknown, name: string) => map[name]);
	}

	it("clears the apple_link cookie when Apple OAuth fails in onError", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const { event } = linkServices();

		await appleWebHandler.onError(event as never, new Error("state mismatch"));

		expect(deleteCookie).toHaveBeenCalledWith(event, "apple_link", expect.objectContaining({ path: "/api/auth/appleweb", sameSite: "none", secure: true }));
		expect(deleteCookie).toHaveBeenCalledWith(event, "apple_signin", expect.objectContaining({ path: "/api/auth/appleweb", sameSite: "none", secure: true }));
	});

	it("clears the apple_link cookie even when Apple returns a payload without sub", async () => {
		cookies({ apple_link: "link-token-for-7" });
		readBody.mockResolvedValue({ state: "oauth-state-1" });
		const { event } = linkServices();

		await appleWebHandler.onSuccess(event as never, { payload: {} });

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

	it("sets a five-minute apple_link cookie and clears apple_signin and nuxt-auth-state when the link starts", async () => {
		requireUserSession.mockResolvedValue({ user: { id: 7 } });
		const { event } = linkServices();

		await appleLinkHandler(event);

		expect(deleteCookie).toHaveBeenCalledWith(event, "apple_signin", expect.objectContaining({ path: "/api/auth/appleweb", sameSite: "none", secure: true }));
		expect(deleteCookie).toHaveBeenCalledWith(event, "nuxt-auth-state", expect.objectContaining({ path: "/", sameSite: "none", secure: true }));
		expect(setCookie).toHaveBeenCalledWith(event, "apple_link", "link-token-for-7", expect.objectContaining({
			sameSite: "none", secure: true, httpOnly: true, path: "/api/auth/appleweb", maxAge: 300,
		}));
	});

	it("does not link on Apple's cross-site callback, and hands the identity to the same-site finish step", async () => {
		cookies({ apple_link: "link-token-for-7" });
		readBody.mockResolvedValue({ state: "oauth-state-1" });
		const { event, userService, appleAuthService } = linkServices();

		const location = await appleWebHandler.onSuccess(event as never, { payload: claims });

		expect(appleAuthService.verifyLinkToken).toHaveBeenCalledWith("link-token-for-7", "oauth-state-1", RUNTIME_SESSION_SECRET);
		expect(userService.tryLinkAppleAccount).not.toHaveBeenCalled();
		expect(userService.findOrCreateAppleUser).not.toHaveBeenCalled();
		expect(appleAuthService.createPendingLinkToken).toHaveBeenCalledWith(7, identity, RUNTIME_SESSION_SECRET);
		expect(setCookie).toHaveBeenCalledWith(event, "apple_link_pending", "pending-for-7", expect.objectContaining({
			sameSite: "lax", httpOnly: true, path: "/api/auth/applelinkfinish", maxAge: 120,
		}));
		expect(location).toBe("/api/auth/applelinkfinish");
	});

	it("refuses to sign in when an expired link cookie disappeared before the callback returned", async () => {
		cookies({});
		readBody.mockResolvedValue({ state: "oauth-state-1" });
		const { event, userService } = linkServices();

		const location = await appleWebHandler.onSuccess(event as never, { payload: claims });

		expect(userService.tryLinkAppleAccount).not.toHaveBeenCalled();
		expect(userService.findOrCreateAppleUser).not.toHaveBeenCalled();
		expect(replaceUserSession).not.toHaveBeenCalled();
		expect(location).toBe("/login?error=apple_oauth_failed");
	});

	it("refuses to sign in when apple_signin does not match the verified OAuth state", async () => {
		cookies({ apple_signin: "signin-token" });
		readBody.mockResolvedValue({ state: "oauth-state-1" });
		const { event, userService, appleAuthService } = linkServices();
		appleAuthService.verifySigninToken.mockResolvedValue(false);

		const location = await appleWebHandler.onSuccess(event as never, { payload: claims });

		expect(appleAuthService.verifySigninToken).toHaveBeenCalledWith("signin-token", "oauth-state-1", RUNTIME_SESSION_SECRET);
		expect(userService.findOrCreateAppleUser).not.toHaveBeenCalled();
		expect(replaceUserSession).not.toHaveBeenCalled();
		expect(location).toBe("/login?error=apple_oauth_failed");
	});

	it("signs in only when positive state-bound apple_signin intent is verified", async () => {
		cookies({ apple_signin: "signin-token" });
		readBody.mockResolvedValue({ state: "oauth-state-1" });
		const { event, userService, appleAuthService } = linkServices();

		const location = await appleWebHandler.onSuccess(event as never, { payload: claims });

		expect(appleAuthService.verifySigninToken).toHaveBeenCalledWith("signin-token", "oauth-state-1", RUNTIME_SESSION_SECRET);
		expect(userService.findOrCreateAppleUser).toHaveBeenCalled();
		expect(replaceUserSession).toHaveBeenCalled();
		expect(location).toBe("/dashboard");
	});

	it("completes web Apple sign-in start and callback using runtimeConfig.session.password when NUXT_SESSION_PASSWORD is unset", async () => {
		const realAppleAuthService = new AppleAuthService();
		const { userService } = linkServices();
		const cookieJar = new Map<string, string>();
		getCookie.mockImplementation((_e: unknown, name: string) => cookieJar.get(name));
		setCookie.mockImplementation((_e: unknown, name: string, value: string) => {
			cookieJar.set(name, value);
		});
		deleteCookie.mockImplementation((_e: unknown, name: string) => {
			cookieJar.delete(name);
		});

		// 1. /api/auth/applestart mints unbound sign-in intent using runtimeConfig.session.password.
		const startRedirect = await appleStartHandler(eventWith({ userService, appleAuthService: realAppleAuthService }, {}, "GET"));
		expect(startRedirect).toBe("/api/auth/appleweb");
		expect(cookieJar.get("apple_signin")).toBeTruthy();

		// 2. GET /api/auth/appleweb binds apple_signin to the generated OAuth state.
		const authRedirect = await appleWebEntryHandler(eventWith({ userService, appleAuthService: realAppleAuthService }, {}, "GET"));
		const state = new URL(authRedirect).searchParams.get("state")!;
		expect(state).toBeTruthy();
		expect(cookieJar.get("nuxt-auth-state")).toBe(state);

		// 3. POST /api/auth/appleweb validates state + bound intent and hands off to the adapter,
		//    then onSuccess signs the user in.
		readBody.mockResolvedValue({ code: "apple-auth-code", state });
		const entryResult = await appleWebEntryHandler(
			eventWith(
				{ userService, appleAuthService: realAppleAuthService },
				{ "content-type": "application/x-www-form-urlencoded" },
				"POST",
			),
		);
		expect(entryResult).toBe("/oauth-adapter-invoked");

		const callbackRedirect = await appleWebHandler.onSuccess(
			eventWith({ userService, appleAuthService: realAppleAuthService }) as never,
			{ payload: claims },
		);
		expect(callbackRedirect).toBe("/dashboard");
		expect(replaceUserSession).toHaveBeenCalled();
	});

	it("gives NUXT_SESSION_PASSWORD precedence over runtimeConfig.session.password when set", async () => {
		const envSecret = "env-session-secret-takes-precedence-32!";
		vi.stubEnv("NUXT_SESSION_PASSWORD", envSecret);
		const { event, appleAuthService } = linkServices();

		await appleStartHandler(event);

		expect(appleAuthService.createSigninToken).toHaveBeenCalledWith(undefined, 600, envSecret);
	});

	it("handles Apple cancellation POSTs for the active attempt before the OAuth adapter, clearing cookies instead of restarting OAuth", async () => {
		cookies({ apple_link: "link-token-for-7", "nuxt-auth-state": "oauth-state-1" });
		readBody.mockResolvedValue({ error: "user_cancelled_authorize", state: "oauth-state-1" });
		const { userService, appleAuthService } = linkServices();
		const event = eventWith(
			{ userService, appleAuthService },
			{ "content-type": "application/x-www-form-urlencoded" },
			"POST",
		);

		const location = await appleWebEntryHandler(event);

		expect(oauthAdapterMock).not.toHaveBeenCalled();
		expect(deleteCookie).toHaveBeenCalledWith(event, "apple_link", expect.objectContaining({ path: "/api/auth/appleweb", sameSite: "none", secure: true }));
		expect(deleteCookie).toHaveBeenCalledWith(event, "apple_signin", expect.objectContaining({ path: "/api/auth/appleweb", sameSite: "none", secure: true }));
		expect(deleteCookie).toHaveBeenCalledWith(event, "apple_link_pending", expect.objectContaining({ path: "/api/auth/applelinkfinish" }));
		expect(deleteCookie).toHaveBeenCalledWith(event, "nuxt-auth-state", expect.objectContaining({ path: "/" }));
		expect(location).toContain("/settings?autherror=");
	});

	it("preserves the newer active attempt's cookies when an older attempt returns a cancellation or stale callback", async () => {
		cookies({ apple_link: "link-token-for-newer", "nuxt-auth-state": "newer-state" });
		const { userService, appleAuthService } = linkServices();

		// Older attempt cancellation
		readBody.mockResolvedValue({ error: "user_cancelled_authorize", state: "older-state" });
		const cancelLocation = await appleWebEntryHandler(
			eventWith(
				{ userService, appleAuthService },
				{ "content-type": "application/x-www-form-urlencoded" },
				"POST",
			),
		);
		expect(cancelLocation).toBe("/login?error=apple_oauth_failed");
		expect(deleteCookie).not.toHaveBeenCalled();
		expect(oauthAdapterMock).not.toHaveBeenCalled();

		// Older attempt success callback
		readBody.mockResolvedValue({ code: "stale-code", state: "older-state" });
		const staleLocation = await appleWebEntryHandler(
			eventWith(
				{ userService, appleAuthService },
				{ "content-type": "application/x-www-form-urlencoded" },
				"POST",
			),
		);
		expect(staleLocation).toBe("/login?error=apple_oauth_failed");
		expect(deleteCookie).not.toHaveBeenCalled();
		expect(oauthAdapterMock).not.toHaveBeenCalled();
	});

	it("preserves a fresh attempt started via applestart when the previous attempt's cancellation arrives before the redirect GET", async () => {
		const realAppleAuthService = new AppleAuthService();
		const { userService } = linkServices();
		const cookieJar = new Map<string, string>();
		getCookie.mockImplementation((_e: unknown, name: string) => cookieJar.get(name));
		setCookie.mockImplementation((_e: unknown, name: string, value: string) => {
			cookieJar.set(name, value);
		});
		deleteCookie.mockImplementation((_e: unknown, name: string) => {
			cookieJar.delete(name);
		});

		// Attempt 1 starts and reaches GET /api/auth/appleweb (sets state1 + bound apple_signin).
		await appleStartHandler(eventWith({ userService, appleAuthService: realAppleAuthService }, {}, "GET"));
		const firstAuthRedirect = await appleWebEntryHandler(eventWith({ userService, appleAuthService: realAppleAuthService }, {}, "GET"));
		const firstState = new URL(firstAuthRedirect).searchParams.get("state")!;
		expect(firstState).toBeTruthy();

		// Attempt 2 starts via /api/auth/applestart, publishing a fresh unbound intent
		// before its redirect GET has run.
		const secondStart = await appleStartHandler(eventWith({ userService, appleAuthService: realAppleAuthService }, {}, "GET"));
		expect(secondStart).toBe("/api/auth/appleweb");
		const freshSigninToken = cookieJar.get("apple_signin");
		expect(freshSigninToken).toBeTruthy();
		expect(cookieJar.has("nuxt-auth-state")).toBe(false);

		// Attempt 1's cancellation arrives before Attempt 2's redirect GET.
		readBody.mockResolvedValue({ error: "user_cancelled_authorize", state: firstState });
		const staleCancel = await appleWebEntryHandler(
			eventWith(
				{ userService, appleAuthService: realAppleAuthService },
				{ "content-type": "application/x-www-form-urlencoded" },
				"POST",
			),
		);
		expect(staleCancel).toBe("/login?error=apple_oauth_failed");
		expect(cookieJar.get("apple_signin")).toBe(freshSigninToken);

		// Attempt 2's redirect GET succeeds and reaches Apple with a brand-new state.
		const secondAuthRedirect = await appleWebEntryHandler(eventWith({ userService, appleAuthService: realAppleAuthService }, {}, "GET"));
		const secondAuthUrl = new URL(secondAuthRedirect);
		expect(secondAuthUrl.origin + secondAuthUrl.pathname).toBe("https://appleid.apple.com/auth/authorize");
		expect(secondAuthUrl.searchParams.get("state")).toBeTruthy();
		expect(secondAuthUrl.searchParams.get("state")).not.toBe(firstState);
	});

	it("does not clear an unbound fresh intent on POST cancellation even if an old nuxt-auth-state cookie is still present", async () => {
		const realAppleAuthService = new AppleAuthService();
		const { userService } = linkServices();
		const unboundLinkToken = await realAppleAuthService.createLinkToken(7, 300, undefined, RUNTIME_SESSION_SECRET);
		cookies({ apple_link: unboundLinkToken!, "nuxt-auth-state": "older-state" });
		readBody.mockResolvedValue({ error: "user_cancelled_authorize", state: "older-state" });

		const location = await appleWebEntryHandler(
			eventWith(
				{ userService, appleAuthService: realAppleAuthService },
				{ "content-type": "application/x-www-form-urlencoded" },
				"POST",
			),
		);

		expect(location).toBe("/login?error=apple_oauth_failed");
		expect(deleteCookie).not.toHaveBeenCalled();
		expect(oauthAdapterMock).not.toHaveBeenCalled();
	});

	it("rejects non-form POSTs (including text/plain string bodies) cleanly without throwing or clearing active cookies", async () => {
		cookies({ apple_signin: "active-signin", "nuxt-auth-state": "active-state" });
		readBody.mockResolvedValue("plain text body");
		const { userService, appleAuthService } = linkServices();
		const event = eventWith(
			{ userService, appleAuthService },
			{ "content-type": "text/plain" },
			"POST",
		);

		const location = await appleWebEntryHandler(event);

		expect(location).toBe("/login?error=apple_oauth_failed");
		expect(readBody).not.toHaveBeenCalled();
		expect(deleteCookie).not.toHaveBeenCalled();
		expect(oauthAdapterMock).not.toHaveBeenCalled();
	});

	it("refuses a POST callback with no intent cookie at the handler boundary without invoking the adapter", async () => {
		cookies({ "nuxt-auth-state": "oauth-state-1" });
		readBody.mockResolvedValue({ code: "auth-code", state: "oauth-state-1" });
		const { userService, appleAuthService } = linkServices();
		const event = eventWith(
			{ userService, appleAuthService },
			{ "content-type": "application/x-www-form-urlencoded" },
			"POST",
		);

		const location = await appleWebEntryHandler(event);

		expect(oauthAdapterMock).not.toHaveBeenCalled();
		expect(deleteCookie).toHaveBeenCalledWith(event, "nuxt-auth-state", expect.objectContaining({ path: "/" }));
		expect(location).toBe("/login?error=apple_oauth_failed");
	});

	it("binds apple_link to the freshly generated OAuth state on GET /api/auth/appleweb", async () => {
		cookies({ apple_link: "pre-start-link-token" });
		const { userService, appleAuthService } = linkServices();
		appleAuthService.createLinkToken.mockResolvedValue("state-bound-link-token");
		const event = eventWith({ userService, appleAuthService }, {}, "GET");

		const location = await appleWebEntryHandler(event);
		const url = new URL(location);
		const generatedState = url.searchParams.get("state");

		expect(url.origin + url.pathname).toBe("https://appleid.apple.com/auth/authorize");
		expect(generatedState).toBeTruthy();
		expect(appleAuthService.verifyLinkToken).toHaveBeenCalledWith("pre-start-link-token", undefined, RUNTIME_SESSION_SECRET);
		expect(appleAuthService.createLinkToken).toHaveBeenCalledWith(7, 300, generatedState, RUNTIME_SESSION_SECRET);
		expect(setCookie).toHaveBeenCalledWith(event, "apple_link", "state-bound-link-token", expect.objectContaining({ maxAge: 300 }));
		expect(setCookie).toHaveBeenCalledWith(event, "nuxt-auth-state", generatedState, expect.objectContaining({ maxAge: 600, path: "/" }));
	});

	it("binds apple_signin to the freshly generated OAuth state on GET /api/auth/appleweb", async () => {
		cookies({ apple_signin: "pre-start-signin-token" });
		const { userService, appleAuthService } = linkServices();
		appleAuthService.createSigninToken.mockResolvedValue("state-bound-signin-token");
		const event = eventWith({ userService, appleAuthService }, {}, "GET");

		const location = await appleWebEntryHandler(event);
		const url = new URL(location);
		const generatedState = url.searchParams.get("state");

		expect(url.origin + url.pathname).toBe("https://appleid.apple.com/auth/authorize");
		expect(generatedState).toBeTruthy();
		expect(appleAuthService.verifySigninToken).toHaveBeenCalledWith("pre-start-signin-token", undefined, RUNTIME_SESSION_SECRET);
		expect(appleAuthService.createSigninToken).toHaveBeenCalledWith(generatedState, 600, RUNTIME_SESSION_SECRET);
		expect(setCookie).toHaveBeenCalledWith(event, "apple_signin", "state-bound-signin-token", expect.objectContaining({ maxAge: 600 }));
	});

	it("finishes the link for the account that started it, still signed in", async () => {
		cookies({ apple_link_pending: "pending-for-7" });
		requireUserSession.mockResolvedValue({ user: { id: 7 } });
		const { event, userService } = linkServices();

		const location = await appleLinkFinish(event);

		expect(userService.tryLinkAppleAccount).toHaveBeenCalledWith(7, identity);
		expect(deleteCookie).toHaveBeenCalledWith(event, "apple_link_pending", expect.objectContaining({ path: "/api/auth/applelinkfinish" }));
		expect(location).toBe("/settings");
	});

	it("refuses when another account has signed in since the link started", async () => {
		cookies({ apple_link_pending: "pending-for-7" });
		requireUserSession.mockResolvedValue({ user: { id: 8 } });
		const { event, userService } = linkServices();

		const location = await appleLinkFinish(event);

		expect(userService.tryLinkAppleAccount).not.toHaveBeenCalled();
		expect(location).toContain("autherror");
	});

	it("refuses, and signs nobody in, when the browser has signed out since", async () => {
		cookies({ apple_link_pending: "pending-for-7" });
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

	it("clears abandoned link cookies and sets apple_signin when starting sign-in via /api/auth/applestart", async () => {
		const { event, appleAuthService } = linkServices();

		const location = await appleStartHandler(event);

		expect(deleteCookie).toHaveBeenCalledWith(event, "apple_link", expect.objectContaining({ path: "/api/auth/appleweb", sameSite: "none", secure: true }));
		expect(deleteCookie).toHaveBeenCalledWith(event, "apple_link_pending", expect.objectContaining({ path: "/api/auth/applelinkfinish", sameSite: "lax", secure: true }));
		expect(deleteCookie).toHaveBeenCalledWith(event, "nuxt-auth-state", expect.objectContaining({ path: "/", sameSite: "none", secure: true }));
		expect(appleAuthService.createSigninToken).toHaveBeenCalledWith(undefined, 600, RUNTIME_SESSION_SECRET);
		expect(setCookie).toHaveBeenCalledWith(event, "apple_signin", "signin-token", expect.objectContaining({ path: "/api/auth/appleweb", sameSite: "none", secure: true, maxAge: 600 }));
		expect(location).toBe("/api/auth/appleweb");
	});

	it("still clears abandoned link cookies and redirects to login when Apple web OAuth is unconfigured on /api/auth/applestart", async () => {
		isAppleWebOAuthConfigured.mockReturnValue(false);
		const { event } = linkServices();

		const location = await appleStartHandler(event);

		expect(deleteCookie).toHaveBeenCalledWith(event, "apple_link", expect.objectContaining({ path: "/api/auth/appleweb", sameSite: "none", secure: true }));
		expect(deleteCookie).toHaveBeenCalledWith(event, "apple_link_pending", expect.objectContaining({ path: "/api/auth/applelinkfinish", sameSite: "lax", secure: true }));
		expect(deleteCookie).toHaveBeenCalledWith(event, "nuxt-auth-state", expect.objectContaining({ path: "/", sameSite: "none", secure: true }));
		expect(deleteCookie).toHaveBeenCalledWith(event, "apple_signin", expect.objectContaining({ path: "/api/auth/appleweb", sameSite: "none", secure: true }));
		expect(location).toBe("/login?error=apple_oauth_failed");
	});

	it("clears all Apple OAuth cookies when the session clears on sign-out", () => {
		const { event } = linkServices();

		expect(clearHooks).toHaveLength(1);
		clearHooks[0]!({}, event);

		expect(deleteCookie).toHaveBeenCalledWith(event, "apple_link", expect.objectContaining({ path: "/api/auth/appleweb", sameSite: "none", secure: true }));
		expect(deleteCookie).toHaveBeenCalledWith(event, "apple_signin", expect.objectContaining({ path: "/api/auth/appleweb", sameSite: "none", secure: true }));
		expect(deleteCookie).toHaveBeenCalledWith(event, "apple_link_pending", expect.objectContaining({ path: "/api/auth/applelinkfinish", sameSite: "lax", secure: true }));
	});

	it("refuses for an account suspended since the link started", async () => {
		cookies({ apple_link_pending: "pending-for-7" });
		requireUserSession.mockResolvedValue({ user: { id: 7 } });
		const { event, userService } = linkServices({ suspendedUntil: Date.now() + 60_000 });

		const location = await appleLinkFinish(event);

		expect(userService.tryLinkAppleAccount).not.toHaveBeenCalled();
		expect(location).toContain("suspended");
	});
});

describe("POST /api/user/deleteAccount re-checks OAuth deletion proof inside the deletion transaction", () => {
	it("passes the confirmation code into deleteAccount and returns an ActionResult when invalidated mid-flight", async () => {
		requireUserSession.mockResolvedValue({ user: { id: 7, username: "sean", email: "s@example.com", emailVerified: true } });
		readBody.mockResolvedValue({ token: "code-123" });
		const deleteAccount = vi.fn().mockRejectedValue(new InvalidAccountDeletionTokenError());
		const services = {
			userService: {
				getActiveSuspension: vi.fn().mockResolvedValue(null),
				getUserById: vi.fn().mockResolvedValue({ Id: 7, Password: null }),
				deleteAccount,
			},
			emailService: {
				verifyAccountDeletionToken: vi.fn().mockResolvedValue({ Success: true, Message: "Token valid" }),
			},
		};

		const result = await deleteAccountHandler(eventWith(services));

		expect(deleteAccount).toHaveBeenCalledWith(7, { deletionToken: "code-123" });
		expect(result.Success).toBe(false);
		expect(clearUserSession).not.toHaveBeenCalled();
	});
});
