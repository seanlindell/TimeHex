import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InvalidAccountDeletionTokenError } from "~~/app/utils/server/services/interfaces/IUserService";
import { AppleAuthService } from "~~/app/utils/server/services/AppleAuthService";
import { appleAttemptCookieNames } from "~~/server/utils/appleLinkCookies";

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
const getQuery = vi.fn<() => Record<string, unknown>>(() => ({}));
const isAppleWebOAuthConfigured = vi.fn(() => true);
const oauthAdapterMock = vi.fn<(...args: unknown[]) => Promise<string>>(async () => "/oauth-adapter-invoked");
const RUNTIME_SESSION_SECRET = "runtime-config-session-secret-32!!";
const runtimeConfig: {
	session: { password: string };
	oauth: {
		apple: {
			teamId: string;
			keyId: string;
			privateKey: string;
			clientId: string;
			redirectURL: string;
			authorizationParams?: Record<string, unknown>;
		};
	};
} = {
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
vi.stubGlobal("getQuery", getQuery);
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
	getCookie.mockReset().mockReturnValue(undefined);
	setCookie.mockReset();
	deleteCookie.mockReset();
	getQuery.mockReset().mockReturnValue({});
	oauthAdapterMock.mockReset().mockImplementation(async () => "/oauth-adapter-invoked");
	delete runtimeConfig.oauth.apple.authorizationParams;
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

	it("clears the attempt's link cookie even when Apple returns a payload without sub", async () => {
		const attemptCookies = appleAttemptCookieNames("oauth-state-1");
		cookies({ [attemptCookies.link]: "link-token-for-7" });
		readBody.mockResolvedValue({ state: "oauth-state-1" });
		const { event } = linkServices();

		await appleWebHandler.onSuccess(event as never, { payload: {} });

		expect(deleteCookie).toHaveBeenCalledWith(event, attemptCookies.link, expect.objectContaining({ path: "/api/auth/appleweb" }));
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

	it("sets a five-minute apple_link cookie and clears apple_signin when the link starts", async () => {
		requireUserSession.mockResolvedValue({ user: { id: 7 } });
		const { event } = linkServices();

		await appleLinkHandler(event);

		expect(deleteCookie).toHaveBeenCalledWith(event, "apple_signin", expect.objectContaining({ path: "/api/auth/appleweb", sameSite: "none", secure: true }));
		expect(setCookie).toHaveBeenCalledWith(event, "apple_link", "link-token-for-7", expect.objectContaining({
			sameSite: "none", secure: true, httpOnly: true, path: "/api/auth/appleweb", maxAge: 300,
		}));
	});

	it("does not link on Apple's cross-site callback, and hands the identity to the same-site finish step", async () => {
		const attemptCookies = appleAttemptCookieNames("oauth-state-1");
		cookies({ [attemptCookies.link]: "link-token-for-7" });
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
		const attemptCookies = appleAttemptCookieNames("oauth-state-1");
		cookies({ [attemptCookies.signin]: "signin-token" });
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
		const attemptCookies = appleAttemptCookieNames("oauth-state-1");
		cookies({ [attemptCookies.signin]: "signin-token" });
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

		// 2. GET /api/auth/appleweb binds apple_signin to attempt-scoped cookies keyed by the generated OAuth state.
		const authRedirect = await appleWebEntryHandler(eventWith({ userService, appleAuthService: realAppleAuthService }, {}, "GET"));
		const state = new URL(authRedirect).searchParams.get("state")!;
		expect(state).toBeTruthy();
		const attemptCookies = appleAttemptCookieNames(state);
		expect(cookieJar.get(attemptCookies.state)).toBe(state);
		expect(cookieJar.get(attemptCookies.signin)).toBeTruthy();
		expect(cookieJar.has("apple_signin")).toBe(false);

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

	it("handles Apple cancellation POSTs for the active attempt before the OAuth adapter, clearing only that attempt's cookies", async () => {
		const attemptCookies = appleAttemptCookieNames("oauth-state-1");
		cookies({ [attemptCookies.link]: "link-token-for-7", [attemptCookies.state]: "oauth-state-1" });
		readBody.mockResolvedValue({ error: "user_cancelled_authorize", state: "oauth-state-1" });
		const { userService, appleAuthService } = linkServices();
		const event = eventWith(
			{ userService, appleAuthService },
			{ "content-type": "application/x-www-form-urlencoded" },
			"POST",
		);

		const location = await appleWebEntryHandler(event);

		expect(oauthAdapterMock).not.toHaveBeenCalled();
		expect(deleteCookie).toHaveBeenCalledWith(event, attemptCookies.state, expect.objectContaining({ path: "/api/auth/appleweb", sameSite: "none", secure: true }));
		expect(deleteCookie).toHaveBeenCalledWith(event, attemptCookies.link, expect.objectContaining({ path: "/api/auth/appleweb", sameSite: "none", secure: true }));
		expect(deleteCookie).toHaveBeenCalledWith(event, attemptCookies.signin, expect.objectContaining({ path: "/api/auth/appleweb", sameSite: "none", secure: true }));
		expect(deleteCookie).toHaveBeenCalledWith(event, attemptCookies.timezone, expect.objectContaining({ path: "/api/auth/appleweb", sameSite: "none", secure: true }));
		expect(location).toContain("/settings?autherror=");
	});

	it("preserves the newer active attempt's cookies when an older attempt returns a cancellation or stale callback", async () => {
		const newerCookies = appleAttemptCookieNames("newer-state");
		cookies({ [newerCookies.link]: "link-token-for-newer", [newerCookies.state]: "newer-state" });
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

		// Attempt 1 starts and reaches GET /api/auth/appleweb (sets attempt1 cookies).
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

	it("does not erase a newer attempt's cookies (or shared nuxt-auth-state) when an earlier callback response finishes late", async () => {
		const realAppleAuthService = new AppleAuthService();
		const { userService } = linkServices();
		// Pre-existing Google OAuth state cookie in the browser.
		const cookieJar = new Map<string, string>([["nuxt-auth-state", "google-oauth-state"]]);

		type CookieOp = { type: "set"; name: string; value: string } | { type: "delete"; name: string };
		type BufferedEvent = ReturnType<typeof eventWith> & {
			_ops: CookieOp[];
			node: {
				req: { headers: Record<string, string | undefined> };
				res: {
					_headers: Map<string, string | string[]>;
					getHeader: (name: string) => string | string[] | undefined;
					setHeader: (name: string, val: string | string[]) => void;
					removeHeader: (name: string) => void;
				};
			};
		};

		function serializeJar() {
			return [...cookieJar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
		}

		function makeBufferedEvent(
			headers: Record<string, string> = {},
			method: string = "GET",
		): BufferedEvent {
			const resHeaders = new Map<string, string | string[]>();
			const base = eventWith({ userService, appleAuthService: realAppleAuthService }, headers, method);
			return Object.assign(base, {
				_ops: [] as CookieOp[],
				node: {
					req: { headers: { cookie: serializeJar() } },
					res: {
						_headers: resHeaders,
						getHeader: (name: string) => resHeaders.get(name.toLowerCase()),
						setHeader: (name: string, val: string | string[]) => { resHeaders.set(name.toLowerCase(), val); },
						removeHeader: (name: string) => { resHeaders.delete(name.toLowerCase()); },
					},
				},
			});
		}

		function applyResponseCookies(ev: BufferedEvent) {
			for (const op of ev._ops) {
				if (op.type === "set") cookieJar.set(op.name, op.value);
				else cookieJar.delete(op.name);
			}
			const rawSetCookie = ev.node.res.getHeader("set-cookie");
			const list = rawSetCookie == null ? [] : (Array.isArray(rawSetCookie) ? rawSetCookie : [rawSetCookie]);
			for (const header of list) {
				const match = /^([^=]+)=([^;]*)/.exec(header);
				if (!match) continue;
				if (/Max-Age=0/i.test(header)) cookieJar.delete(match[1]!);
				else cookieJar.set(match[1]!, match[2]!);
			}
		}

		// Snapshot cookies at request start from each event's req.headers.cookie, and buffer
		// setCookie/deleteCookie onto each response so we can apply Attempt 1's response AFTER Attempt 2 starts.
		getCookie.mockImplementation((ev: BufferedEvent, name: string) => {
			const raw = ev.node?.req?.headers?.cookie ?? "";
			for (const pair of raw.split(";")) {
				const trimmed = pair.trim();
				const eq = trimmed.indexOf("=");
				if (eq !== -1 && trimmed.slice(0, eq) === name) return trimmed.slice(eq + 1);
			}
			return undefined;
		});
		setCookie.mockImplementation((ev: BufferedEvent, name: string, value: string) => {
			ev._ops.push({ type: "set", name, value });
		});
		deleteCookie.mockImplementation((ev: BufferedEvent, name: string) => {
			ev._ops.push({ type: "delete", name });
		});

		// 1. Tab 1 starts Attempt 1 with America/New_York.
		getQuery.mockReturnValue({ timezone: "America/New_York" });
		const start1 = makeBufferedEvent({}, "GET");
		await appleStartHandler(start1);
		applyResponseCookies(start1);
		const get1 = makeBufferedEvent({}, "GET");
		const authUrl1 = await appleWebEntryHandler(get1);
		applyResponseCookies(get1);
		const state1 = new URL(authUrl1).searchParams.get("state")!;

		// 2. Tab 1 receives POST /api/auth/appleweb while state1 is current.
		//    Simulate nuxt-auth-utils' adapter queueing `nuxt-auth-state=; Max-Age=0` and
		//    then waiting on Apple's token/JWKS network round-trip.
		let releaseFirstProvider!: () => void;
		const firstProviderPaused = new Promise<void>((resolve) => { releaseFirstProvider = resolve; });
		let adapterEntered!: () => void;
		const adapterEnteredPromise = new Promise<void>((resolve) => { adapterEntered = resolve; });
		let syntheticStateSeenByAdapter = "";

		oauthAdapterMock.mockImplementationOnce(async (ev: unknown) => {
			const buffered = ev as BufferedEvent;
			syntheticStateSeenByAdapter = getCookie(buffered, "nuxt-auth-state") ?? "";
			// Mirror nuxt-auth-utils' `handleState` deleting the shared `nuxt-auth-state` cookie.
			buffered.node.res.setHeader("set-cookie", "nuxt-auth-state=; Max-Age=0; Path=/");
			adapterEntered();
			await firstProviderPaused;
			return await appleWebHandler.onSuccess(buffered as never, { payload: claims });
		});

		readBody.mockResolvedValue({ code: "code-1", state: state1 });
		const post1 = makeBufferedEvent({ "content-type": "application/x-www-form-urlencoded" }, "POST");
		const post1Promise = appleWebEntryHandler(post1);
		await adapterEnteredPromise;
		expect(syntheticStateSeenByAdapter).toBe(state1);

		// 3. While Tab 1 is awaiting Apple, Tab 2 starts Attempt 2 with Europe/Kyiv.
		getQuery.mockReturnValue({ timezone: "Europe/Kyiv" });
		const start2 = makeBufferedEvent({}, "GET");
		await appleStartHandler(start2);
		applyResponseCookies(start2);
		const get2 = makeBufferedEvent({}, "GET");
		const authUrl2 = await appleWebEntryHandler(get2);
		applyResponseCookies(get2);
		const state2 = new URL(authUrl2).searchParams.get("state")!;
		expect(state2).not.toBe(state1);

		// 4. Tab 1's delayed provider response finally finishes and its cookie headers are applied.
		releaseFirstProvider();
		expect(await post1Promise).toBe("/dashboard");
		applyResponseCookies(post1);

		// Neither Tab 2's attempt cookies nor the unrelated Google `nuxt-auth-state` were erased.
		const attempt2Cookies = appleAttemptCookieNames(state2);
		expect(post1.node.res.getHeader("set-cookie")).toBeUndefined();
		expect(cookieJar.get("nuxt-auth-state")).toBe("google-oauth-state");
		expect(cookieJar.get(attempt2Cookies.state)).toBe(state2);
		expect(cookieJar.get(attempt2Cookies.signin)).toBeTruthy();
		expect(cookieJar.get(attempt2Cookies.timezone)).toBe("Europe/Kyiv");

		// 5. Tab 2's callback succeeds with its own Europe/Kyiv timezone.
		userService.findOrCreateAppleUser.mockClear();
		oauthAdapterMock.mockImplementationOnce(async (ev: unknown) => {
			return await appleWebHandler.onSuccess(ev as never, { payload: claims });
		});
		readBody.mockResolvedValue({ code: "code-2", state: state2 });
		const post2 = makeBufferedEvent({ "content-type": "application/x-www-form-urlencoded" }, "POST");
		expect(await appleWebEntryHandler(post2)).toBe("/dashboard");
		expect(userService.findOrCreateAppleUser).toHaveBeenCalledWith(expect.anything(), undefined, "Europe/Kyiv", true);

		// 6. Same isolation holds when a delayed earlier callback ends in onError
		//    while a newer attempt is already in flight.
		vi.spyOn(console, "error").mockImplementation(() => {});
		getQuery.mockReturnValue({ timezone: "America/Chicago" });
		const start3 = makeBufferedEvent({}, "GET");
		await appleStartHandler(start3);
		applyResponseCookies(start3);
		const get3 = makeBufferedEvent({}, "GET");
		const authUrl3 = await appleWebEntryHandler(get3);
		applyResponseCookies(get3);
		const state3 = new URL(authUrl3).searchParams.get("state")!;

		let releaseErrorProvider!: () => void;
		const errorProviderPaused = new Promise<void>((resolve) => { releaseErrorProvider = resolve; });
		let errorAdapterEntered!: () => void;
		const errorAdapterEnteredPromise = new Promise<void>((resolve) => { errorAdapterEntered = resolve; });

		oauthAdapterMock.mockImplementationOnce(async (ev: unknown) => {
			const buffered = ev as BufferedEvent;
			buffered.node.res.setHeader("set-cookie", "nuxt-auth-state=; Max-Age=0; Path=/");
			errorAdapterEntered();
			await errorProviderPaused;
			return await appleWebHandler.onError(buffered as never, new Error("upstream 502"));
		});

		readBody.mockResolvedValue({ code: "code-3", state: state3 });
		const post3 = makeBufferedEvent({ "content-type": "application/x-www-form-urlencoded" }, "POST");
		const post3Promise = appleWebEntryHandler(post3);
		await errorAdapterEnteredPromise;

		getQuery.mockReturnValue({ timezone: "Asia/Tokyo" });
		const start4 = makeBufferedEvent({}, "GET");
		await appleStartHandler(start4);
		applyResponseCookies(start4);

		releaseErrorProvider();
		expect(await post3Promise).toBe("/login?error=apple_oauth_failed");
		applyResponseCookies(post3);

		// Attempt 4's pre-start cookies (before its GET) and Google's nuxt-auth-state survive intact.
		expect(post3.node.res.getHeader("set-cookie")).toBeUndefined();
		expect(cookieJar.get("nuxt-auth-state")).toBe("google-oauth-state");
		expect(cookieJar.get("apple_signin")).toBeTruthy();
		expect(cookieJar.get("oauth_signup_timezone")).toBe("Asia/Tokyo");
	});

	it("does not clear an unbound fresh intent on POST cancellation even if an old state cookie is present", async () => {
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
		const attemptCookies = appleAttemptCookieNames("active-state");
		cookies({ [attemptCookies.signin]: "active-signin", [attemptCookies.state]: "active-state" });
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
		const attemptCookies = appleAttemptCookieNames("oauth-state-1");
		cookies({ [attemptCookies.state]: "oauth-state-1" });
		readBody.mockResolvedValue({ code: "auth-code", state: "oauth-state-1" });
		const { userService, appleAuthService } = linkServices();
		const event = eventWith(
			{ userService, appleAuthService },
			{ "content-type": "application/x-www-form-urlencoded" },
			"POST",
		);

		const location = await appleWebEntryHandler(event);

		expect(oauthAdapterMock).not.toHaveBeenCalled();
		expect(deleteCookie).toHaveBeenCalledWith(event, attemptCookies.state, expect.objectContaining({ path: "/api/auth/appleweb" }));
		expect(location).toBe("/login?error=apple_oauth_failed");
	});

	it("binds apple_link to attempt-scoped cookies on GET /api/auth/appleweb and forwards custom authorizationParams while protecting reserved params", async () => {
		cookies({ apple_link: "pre-start-link-token" });
		runtimeConfig.oauth.apple.authorizationParams = {
			locale: "ja_JP",
			prompt: "consent",
			// Reserved params must never be overridden by authorizationParams.
			state: "attacker-state",
			response_mode: "query",
			response_type: "token",
			client_id: "wrong.client",
			redirect_uri: "https://evil.example/cb",
			scope: "openid",
		};
		const { userService, appleAuthService } = linkServices();
		appleAuthService.createLinkToken.mockResolvedValue("state-bound-link-token");
		const event = eventWith({ userService, appleAuthService }, {}, "GET");

		const location = await appleWebEntryHandler(event);
		const url = new URL(location);
		const generatedState = url.searchParams.get("state")!;
		const attemptCookies = appleAttemptCookieNames(generatedState);

		expect(url.origin + url.pathname).toBe("https://appleid.apple.com/auth/authorize");
		expect(generatedState).toBeTruthy();
		expect(generatedState).not.toBe("attacker-state");
		expect(url.searchParams.get("locale")).toBe("ja_JP");
		expect(url.searchParams.get("prompt")).toBe("consent");
		expect(url.searchParams.get("response_mode")).toBe("form_post");
		expect(url.searchParams.get("response_type")).toBe("code");
		expect(url.searchParams.get("client_id")).toBe("net.timehex.web");
		expect(url.searchParams.get("redirect_uri")).toBe("https://timehex.net/api/auth/appleweb");
		expect(url.searchParams.get("scope")).toBe("name email");
		expect(appleAuthService.verifyLinkToken).toHaveBeenCalledWith("pre-start-link-token", undefined, RUNTIME_SESSION_SECRET);
		expect(appleAuthService.createLinkToken).toHaveBeenCalledWith(7, 300, generatedState, RUNTIME_SESSION_SECRET);
		expect(deleteCookie).toHaveBeenCalledWith(event, "apple_link", expect.objectContaining({ path: "/api/auth/appleweb" }));
		expect(setCookie).toHaveBeenCalledWith(event, attemptCookies.link, "state-bound-link-token", expect.objectContaining({ maxAge: 300 }));
		expect(setCookie).toHaveBeenCalledWith(event, attemptCookies.state, generatedState, expect.objectContaining({ maxAge: 600, path: "/api/auth/appleweb" }));
	});

	it("binds apple_signin and signup timezone to attempt-scoped cookies on GET /api/auth/appleweb", async () => {
		cookies({ apple_signin: "pre-start-signin-token", oauth_signup_timezone: "Asia/Tokyo" });
		const { userService, appleAuthService } = linkServices();
		appleAuthService.createSigninToken.mockResolvedValue("state-bound-signin-token");
		const event = eventWith({ userService, appleAuthService }, {}, "GET");

		const location = await appleWebEntryHandler(event);
		const url = new URL(location);
		const generatedState = url.searchParams.get("state")!;
		const attemptCookies = appleAttemptCookieNames(generatedState);

		expect(url.origin + url.pathname).toBe("https://appleid.apple.com/auth/authorize");
		expect(generatedState).toBeTruthy();
		expect(appleAuthService.verifySigninToken).toHaveBeenCalledWith("pre-start-signin-token", undefined, RUNTIME_SESSION_SECRET);
		expect(appleAuthService.createSigninToken).toHaveBeenCalledWith(generatedState, 600, RUNTIME_SESSION_SECRET);
		expect(deleteCookie).toHaveBeenCalledWith(event, "apple_signin", expect.objectContaining({ path: "/api/auth/appleweb" }));
		expect(setCookie).toHaveBeenCalledWith(event, attemptCookies.signin, "state-bound-signin-token", expect.objectContaining({ maxAge: 600 }));
		expect(setCookie).toHaveBeenCalledWith(event, attemptCookies.timezone, "Asia/Tokyo", expect.objectContaining({ maxAge: 600 }));
		expect(setCookie).toHaveBeenCalledWith(event, attemptCookies.state, generatedState, expect.objectContaining({ maxAge: 600 }));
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
