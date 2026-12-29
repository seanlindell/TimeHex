import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InvalidAccountDeletionTokenError } from "~~/app/utils/server/services/interfaces/IUserService";
import { mockAppleTokenService } from "../helpers/mocks";
import { AppleAuthService } from "~~/app/utils/server/services/AppleAuthService";

// Password reset start, native Apple linking and the web Apple link/sign-in flow
// (hackathon 2026-11-30: DAT-3/ACC-2, SEC-3, SEC2-1). Cases carried over from
// the explore-data, explore-accounts, explore-security and explore-security2
// branches, plus the direct-redirect single-cookie Apple flow and finish step.
// The real `authorizeRequest` runs; only the Nitro auto-imports are stubbed.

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
vi.stubGlobal("getRequestURL", () => new URL("https://timehex.net/api/auth/applestart"));
vi.stubGlobal("useRuntimeConfig", () => runtimeConfig);
vi.stubGlobal("getClientIp", () => "203.0.113.9");
vi.stubGlobal("isEmailDeliveryConfigured", () => true);
vi.stubGlobal("isAppleWebOAuthConfigured", isAppleWebOAuthConfigured);
vi.stubGlobal("signupsEnabledByConfig", () => true);
vi.stubGlobal("unverifiedAccountMessage", (await import("~~/shared/utils/providerSignIn")).unverifiedAccountMessage);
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

const appleTokenService: Record<string, unknown> = mockAppleTokenService();
const allow = { Allowed: true, RetryAfterSeconds: 0 };
const notSignedIn = () => new MockHttpError({ statusCode: 401, statusMessage: "Unauthorized" });

function eventWith(services: Record<string, unknown>, headers: Record<string, string> = {}, method: string = "POST") {
	return {
		method,
		headers: new Headers(headers),
		context: { container: { resolve: (name: string) => ({ appleTokenService, ...services })[name] } },
	};
}

beforeEach(() => {
	vi.clearAllMocks();
	Object.assign(appleTokenService, mockAppleTokenService());
	// Isolate from any NUXT_SESSION_PASSWORD exported in the host shell so
	// runtimeConfig.session.password fixture assertions are deterministic.
	vi.stubEnv("NUXT_SESSION_PASSWORD", undefined);
	getCookie.mockReset().mockReturnValue(undefined);
	setCookie.mockReset();
	deleteCookie.mockReset();
	getQuery.mockReset().mockReturnValue({});
	delete runtimeConfig.oauth.apple.authorizationParams;
	isAppleWebOAuthConfigured.mockReturnValue(true);
});

afterEach(() => {
	vi.unstubAllEnvs();
});

describe("POST /api/email/startResetPassword reads the account, not the session cookie's copy (DAT-3, ACC-2)", () => {
	let sendPasswordResetEmailForUser: ReturnType<typeof vi.fn>;
	let getUserById: ReturnType<typeof vi.fn>;
	let services: Record<string, unknown>;

	beforeEach(() => {
		sendPasswordResetEmailForUser = vi.fn().mockResolvedValue(true);
		getUserById = vi.fn().mockResolvedValue({ Id: 7, Email: "new@example.com", EmailVerified: true });
		services = {
			userService: { getAccountAccess: vi.fn().mockResolvedValue({ Exists: true, SuspendedUntil: null, SessionVersion: 0 }), getUserById },
			rateLimitService: { consume: vi.fn().mockResolvedValue(allow) },
			passwordResetService: { sendPasswordResetEmailForUser },
		};
	});

	it("sends the reset email once the address has been verified since the session signed in", async () => {
		requireUserSession.mockResolvedValue({ user: { id: 7, username: "sean", email: "new@example.com", emailVerified: false } });

		const result = await startResetPassword(eventWith(services));

		expect(result.Success).toBe(true);
		expect(sendPasswordResetEmailForUser).toHaveBeenCalledWith(7);
	});

	it("binds the reset to the authenticated account ID rather than an email lookup", async () => {
		requireUserSession.mockResolvedValue({ user: { id: 7, username: "sean", email: "old@example.com", emailVerified: true } });

		await startResetPassword(eventWith(services));

		expect(sendPasswordResetEmailForUser).toHaveBeenCalledWith(7);
	});

	// #287, ACC-5: the link goes to the stored address, and following it
	// verifies that address, so an unverified account may reset too.
	it("sends the reset to an account whose address is not verified", async () => {
		requireUserSession.mockResolvedValue({ user: { id: 7, username: "sean", email: "old@example.com", emailVerified: true } });
		getUserById.mockResolvedValue({ Id: 7, Email: "new@example.com", EmailVerified: false });

		const result = await startResetPassword(eventWith(services));

		expect(result.Success).toBe(true);
		expect(sendPasswordResetEmailForUser).toHaveBeenCalledWith(7);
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
			Status: "ok", UserId: 9, Username: "apple-user", Email: "a@privaterelay.appleid.com", EmailVerified: true, SessionVersion: 2,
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
			userService: { getAccountAccess: vi.fn().mockResolvedValue({ Exists: true, SuspendedUntil: null, SessionVersion: 0 }), tryLinkAppleAccount, findOrCreateAppleUser },
			appleAuthService: {
				exchangeNativeAuthorizationCode: vi.fn().mockResolvedValue("apple-refresh-token"),
				verifyIdentityToken: vi.fn().mockResolvedValue({
					ClientId: "net.timehex.app", AppleUserId: "someone-elses-apple-id", Email: "x@privaterelay.appleid.com", EmailVerified: true, IsPrivateEmail: true,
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
		(services.userService as { getAccountAccess: ReturnType<typeof vi.fn> }).getAccountAccess.mockResolvedValue({ Exists: true, SuspendedUntil: Date.now() + 60_000, SessionVersion: 0 });

		const error = await appleHandler(eventWith(services)).catch((err: unknown) => err);

		expect(error).toBeInstanceOf(MockHttpError);
		expect((error as MockHttpError).statusCode).toBe(403);
		expect(tryLinkAppleAccount).not.toHaveBeenCalled();
		expect(findOrCreateAppleUser).not.toHaveBeenCalled();
	});

	it("still signs in the native app, which calls it with no key", async () => {
		const result = await appleHandler(eventWith(services));

		expect(tryLinkAppleAccount).not.toHaveBeenCalled();
		// Under the version read with the identity (#287).
		expect(createApiKey).toHaveBeenCalledWith(9, "iPhone", "edit", 2);
		expect(result.Success).toBe(true);
	});

	describe("the refresh token kept for revoking the sign-in later", () => {
		const sealed = { ClientId: "net.timehex.app", SealedToken: "v1.sealed" };
		const exchange = () => (services.appleAuthService as { exchangeNativeAuthorizationCode: ReturnType<typeof vi.fn> }).exchangeNativeAuthorizationCode;
		const post = (body: Record<string, unknown> = {}) =>
			readBody.mockResolvedValue({ identityToken: "identity-token", nonce: "raw-nonce", deviceName: "iPhone", ...body });

		it("trades the authorization code for it and saves it on the account signed in to", async () => {
			vi.mocked(appleTokenService.sealToken as () => unknown).mockReturnValue(sealed);
			post({ authorizationCode: "apple-code" });

			expect((await appleHandler(eventWith(services))).Success).toBe(true);

			expect(exchange()).toHaveBeenCalledWith("apple-code", expect.objectContaining({ ClientId: "net.timehex.app" }));
			expect(appleTokenService.sealToken).toHaveBeenCalledWith("net.timehex.app", "apple-refresh-token");
			expect(appleTokenService.saveToken).toHaveBeenCalledWith(9, "someone-elses-apple-id", sealed);
		});

		it("signs in without one when Apple would not trade the code", async () => {
			post({ authorizationCode: "stale-code" });
			exchange().mockResolvedValue(null);

			expect((await appleHandler(eventWith(services))).Success).toBe(true);
			expect(createApiKey).toHaveBeenCalled();
		});

		it.each([undefined, null, "", 7, { a: 1 }])("signs in an app that sends %j for the code, asking Apple nothing", async (authorizationCode) => {
			post({ authorizationCode });

			expect((await appleHandler(eventWith(services))).Success).toBe(true);
			expect(exchange()).not.toHaveBeenCalled();
		});

		it("spends no code on a refused sign-in", async () => {
			post({ authorizationCode: "apple-code" });
			findOrCreateAppleUser.mockResolvedValue({ Status: "signups_disabled" });

			expect((await appleHandler(eventWith(services))).Success).toBe(false);
			expect(exchange()).not.toHaveBeenCalled();
		});
	});

	it("still links for a signed-in browser session", async () => {
		requireUserSession.mockResolvedValue({ user: { id: 7, username: "sean", email: "s@example.com", emailVerified: true } });

		const result = await appleHandler(eventWith(services));

		expect(tryLinkAppleAccount).toHaveBeenCalledWith(7, expect.objectContaining({ AppleUserId: "someone-elses-apple-id" }), 0);
		expect(result.Success).toBe(true);
	});
});

describe("the web Apple sign-in and link flow (SEC2-1)", () => {
	const claims = { sub: "apple-sub-1", email: "s@example.com", email_verified: true };
	const identity = { AppleUserId: "apple-sub-1", Email: "s@example.com", EmailVerified: true, IsPrivateEmail: false };

	function linkServices(overrides: {
		pendingUserId?: number;
		pendingState?: string;
		pendingSessionKey?: string | null;
		suspendedUntil?: number | null;
	} = {}) {
		const userService = {
			getActiveSuspension: vi.fn().mockResolvedValue(overrides.suspendedUntil ?? null),
			getAccountAccess: vi.fn().mockResolvedValue({ Exists: true, SuspendedUntil: overrides.suspendedUntil ?? null, SessionVersion: 0 }),
			tryLinkAppleAccount: vi.fn().mockResolvedValue("linked"),
			findOrCreateAppleUser: vi.fn().mockResolvedValue({
				Status: "ok", UserId: 9, Username: "apple-user", Email: "a@example.com", EmailVerified: true,
			}),
		};
		const appleAuthService = {
			createFlowToken: vi.fn().mockResolvedValue("signed-flow-token"),
			verifyFlowToken: vi.fn().mockResolvedValue({
				Intent: "link" as const,
				State: "oauth-state-1",
				UserId: 7,
				SessionKey: "id:sess-1|at:1000",
			}),
			exchangeWebAuthorizationCode: vi.fn().mockResolvedValue(claims),
			createPendingLinkToken: vi.fn().mockResolvedValue("pending-for-7"),
			verifyPendingLinkToken: vi.fn().mockResolvedValue({
				UserId: overrides.pendingUserId ?? 7,
				State: overrides.pendingState ?? "oauth-state-1",
				SessionKey: overrides.pendingSessionKey !== undefined ? overrides.pendingSessionKey : null,
				Identity: identity,
			}),
		};
		return { userService, appleAuthService, event: eventWith({ userService, appleAuthService }) };
	}

	function cookies(map: Record<string, string | undefined>) {
		getCookie.mockImplementation((_event: unknown, name: string) => map[name]);
	}

	function attachCookieJar() {
		const cookieJar = new Map<string, string>();
		getCookie.mockImplementation((_e: unknown, name: string) => cookieJar.get(name));
		setCookie.mockImplementation((_e: unknown, name: string, value: string) => {
			cookieJar.set(name, value);
		});
		deleteCookie.mockImplementation((_e: unknown, name: string) => {
			cookieJar.delete(name);
		});
		return cookieJar;
	}

	it("clears apple_oauth_flow when Apple OAuth fails in onError", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const { event } = linkServices();

		await appleWebHandler.onError(event as never, new Error("token exchange failed"));

		expect(deleteCookie).toHaveBeenCalledWith(event, "apple_oauth_flow", expect.objectContaining({ path: "/api/auth/appleweb", sameSite: "none", secure: true }));
	});

	it("refuses to set apple_oauth_flow when Apple web OAuth is not configured on /api/auth/applelink", async () => {
		requireUserSession.mockResolvedValue({ id: "sess-1", signedInAt: 1000, user: { id: 7 } });
		isAppleWebOAuthConfigured.mockReturnValue(false);
		const { event, appleAuthService } = linkServices();

		const location = await appleLinkHandler(event);

		expect(setCookie).not.toHaveBeenCalled();
		expect(appleAuthService.createFlowToken).not.toHaveBeenCalled();
		expect(location).toContain("autherror");
	});

	it("mints a five-minute apple_oauth_flow link cookie and redirects straight to Apple on /api/auth/applelink", async () => {
		requireUserSession.mockResolvedValue({ id: "sess-1", signedInAt: 1000, user: { id: 7 } });
		runtimeConfig.oauth.apple.authorizationParams = {
			locale: "ja_JP",
			prompt: "consent",
			// Reserved parameters must never be overridden by authorizationParams.
			state: "attacker-state",
			response_mode: "query",
			response_type: "token",
			client_id: "wrong.client",
			redirect_uri: "https://evil.example/cb",
			scope: "openid",
		};
		const { event, appleAuthService } = linkServices();

		const location = await appleLinkHandler(event);
		const url = new URL(location);
		const state = url.searchParams.get("state")!;

		expect(url.origin + url.pathname).toBe("https://appleid.apple.com/auth/authorize");
		expect(state).toBeTruthy();
		expect(state).not.toBe("attacker-state");
		expect(url.searchParams.get("locale")).toBe("ja_JP");
		expect(url.searchParams.get("prompt")).toBe("consent");
		expect(url.searchParams.get("response_mode")).toBe("form_post");
		expect(url.searchParams.get("response_type")).toBe("code");
		expect(url.searchParams.get("client_id")).toBe("net.timehex.web");
		expect(url.searchParams.get("redirect_uri")).toBe("https://timehex.net/api/auth/appleweb");
		expect(url.searchParams.get("scope")).toBe("name email");
		expect(appleAuthService.createFlowToken).toHaveBeenCalledWith(
			{ Intent: "link", State: state, UserId: 7, SessionKey: "id:sess-1|at:1000" },
			300,
			RUNTIME_SESSION_SECRET,
		);
		expect(deleteCookie).toHaveBeenCalledWith(event, "apple_link_pending", expect.objectContaining({ path: "/api/auth/applelinkfinish" }));
		expect(setCookie).toHaveBeenCalledWith(event, "apple_oauth_flow", "signed-flow-token", expect.objectContaining({
			sameSite: "none", secure: true, httpOnly: true, path: "/api/auth/appleweb", maxAge: 300,
		}));
	});

	it("mints a ten-minute apple_oauth_flow signin cookie with timezone and redirects straight to Apple on /api/auth/applestart", async () => {
		getQuery.mockReturnValue({ timezone: "Europe/Kyiv" });
		runtimeConfig.oauth.apple.authorizationParams = { locale: "uk_UA", state: "blocked" };
		const { event, appleAuthService } = linkServices();

		const location = await appleStartHandler(event);
		const url = new URL(location);
		const state = url.searchParams.get("state")!;

		expect(url.origin + url.pathname).toBe("https://appleid.apple.com/auth/authorize");
		expect(state).toBeTruthy();
		expect(state).not.toBe("blocked");
		expect(url.searchParams.get("locale")).toBe("uk_UA");
		expect(deleteCookie).toHaveBeenCalledWith(event, "apple_link_pending", expect.objectContaining({ path: "/api/auth/applelinkfinish" }));
		expect(appleAuthService.createFlowToken).toHaveBeenCalledWith(
			{ Intent: "signin", State: state, Timezone: "Europe/Kyiv" },
			600,
			RUNTIME_SESSION_SECRET,
		);
		expect(setCookie).toHaveBeenCalledWith(event, "apple_oauth_flow", "signed-flow-token", expect.objectContaining({
			path: "/api/auth/appleweb", sameSite: "none", secure: true, maxAge: 600,
		}));
	});

	it("clears apple_oauth_flow and redirects to login when Apple web OAuth is unconfigured on /api/auth/applestart", async () => {
		isAppleWebOAuthConfigured.mockReturnValue(false);
		const { event } = linkServices();

		const location = await appleStartHandler(event);

		expect(deleteCookie).toHaveBeenCalledWith(event, "apple_link_pending", expect.objectContaining({ path: "/api/auth/applelinkfinish" }));
		expect(deleteCookie).toHaveBeenCalledWith(event, "apple_oauth_flow", expect.objectContaining({ path: "/api/auth/appleweb", sameSite: "none", secure: true }));
		expect(location).toBe("/login?error=apple_oauth_failed");
	});

	it("gives NUXT_SESSION_PASSWORD precedence over runtimeConfig.session.password when set", async () => {
		const envSecret = "env-session-secret-takes-precedence-32!";
		vi.stubEnv("NUXT_SESSION_PASSWORD", envSecret);
		const { event, appleAuthService } = linkServices();

		await appleStartHandler(event);

		expect(appleAuthService.createFlowToken).toHaveBeenCalledWith(
			expect.objectContaining({ Intent: "signin" }),
			600,
			envSecret,
		);
	});

	it("completes web Apple sign-in start and callback using runtimeConfig.session.password when NUXT_SESSION_PASSWORD is unset", async () => {
		const realAppleAuthService = new AppleAuthService();
		vi.spyOn(realAppleAuthService, "exchangeWebAuthorizationCode").mockResolvedValue(claims);
		const { userService } = linkServices();
		const cookieJar = attachCookieJar();

		getQuery.mockReturnValue({ timezone: "Asia/Tokyo" });
		const authRedirect = await appleStartHandler(eventWith({ userService, appleAuthService: realAppleAuthService }, {}, "GET"));
		const state = new URL(authRedirect).searchParams.get("state")!;
		expect(state).toBeTruthy();
		expect(cookieJar.get("apple_oauth_flow")).toBeTruthy();

		readBody.mockResolvedValue({ code: "apple-auth-code", state });
		const callbackRedirect = await appleWebEntryHandler(
			eventWith(
				{ userService, appleAuthService: realAppleAuthService },
				{ "content-type": "application/x-www-form-urlencoded" },
				"POST",
			),
		);
		expect(callbackRedirect).toBe("/dashboard");
		expect(cookieJar.has("apple_oauth_flow")).toBe(false);
		expect(userService.findOrCreateAppleUser).toHaveBeenCalledWith(expect.anything(), undefined, "Asia/Tokyo", true);
		expect(replaceUserSession).toHaveBeenCalled();
	});

	it("does not link on Apple's cross-site callback, and hands the identity + state to the same-site finish step", async () => {
		cookies({ apple_oauth_flow: "signed-flow-token" });
		readBody.mockResolvedValue({ code: "apple-code", state: "oauth-state-1" });
		const { userService, appleAuthService } = linkServices();
		const event = eventWith({ userService, appleAuthService }, { "content-type": "application/x-www-form-urlencoded" }, "POST");

		const location = await appleWebEntryHandler(event);

		expect(appleAuthService.verifyFlowToken).toHaveBeenCalledWith("signed-flow-token", "oauth-state-1", RUNTIME_SESSION_SECRET);
		expect(deleteCookie).toHaveBeenCalledWith(event, "apple_oauth_flow", expect.objectContaining({ path: "/api/auth/appleweb" }));
		expect(userService.tryLinkAppleAccount).not.toHaveBeenCalled();
		expect(userService.findOrCreateAppleUser).not.toHaveBeenCalled();
		expect(appleAuthService.createPendingLinkToken).toHaveBeenCalledWith(
			7,
			identity,
			"oauth-state-1",
			"id:sess-1|at:1000",
			RUNTIME_SESSION_SECRET,
			null,
		);
		expect(setCookie).toHaveBeenCalledWith(event, "apple_link_pending", "pending-for-7", expect.objectContaining({
			sameSite: "lax", httpOnly: true, path: "/api/auth/applelinkfinish", maxAge: 120,
		}));
		expect(location).toBe("/api/auth/applelinkfinish?state=oauth-state-1");
	});

	it("saves the refresh token of a web sign-in on the account, under the Services ID", async () => {
		const sealed = { ClientId: "net.timehex.web", SealedToken: "v1.sealed" };
		vi.mocked(appleTokenService.sealToken as () => unknown).mockReturnValue(sealed);
		const { event } = linkServices();

		await appleWebHandler.onSuccess(event as never, {
			flow: { Intent: "signin", State: "s", Timezone: null },
			payload: { ...claims, refreshToken: "apple-refresh-token" },
			clientId: "net.timehex.web",
		});

		expect(appleTokenService.sealToken).toHaveBeenCalledWith("net.timehex.web", "apple-refresh-token");
		expect(appleTokenService.saveToken).toHaveBeenCalledWith(9, "apple-sub-1", sealed);
	});

	it("carries the encrypted refresh token of a web link to the finish step, and saves it only once linked", async () => {
		const sealed = { ClientId: "net.timehex.web", SealedToken: "v1.sealed" };
		vi.mocked(appleTokenService.sealToken as () => unknown).mockReturnValue(sealed);
		const real = new AppleAuthService();
		const { userService } = linkServices();
		const jar = attachCookieJar();
		const session = { id: "sess-1", signedInAt: 1000, user: { id: 7 } };

		await appleWebHandler.onSuccess(eventWith({ userService, appleAuthService: real }) as never, {
			flow: { Intent: "link", State: "s", UserId: 7, SessionKey: "id:sess-1|at:1000" },
			payload: { ...claims, refreshToken: "apple-refresh-token" },
			clientId: "net.timehex.web",
		});
		expect(appleTokenService.saveToken).not.toHaveBeenCalled();
		const pendingCookie = jar.get("apple_link_pending")!;

		requireUserSession.mockResolvedValue(session);
		getQuery.mockReturnValue({ state: "s" });
		expect(await appleLinkFinish(eventWith({ userService, appleAuthService: real }, {}, "GET"))).toBe("/settings");
		expect(appleTokenService.saveToken).toHaveBeenCalledWith(7, "apple-sub-1", sealed);

		// A link that is refused saves nothing.
		vi.mocked(appleTokenService.saveToken as () => unknown).mockClear();
		jar.set("apple_link_pending", pendingCookie);
		userService.tryLinkAppleAccount.mockResolvedValue("conflict");
		await appleLinkFinish(eventWith({ userService, appleAuthService: real }, {}, "GET"));
		expect(appleTokenService.saveToken).not.toHaveBeenCalled();
	});

	it("refuses to sign in when an expired flow cookie disappeared before the callback returned", async () => {
		cookies({});
		readBody.mockResolvedValue({ code: "apple-code", state: "oauth-state-1" });
		const { userService, appleAuthService } = linkServices();
		const event = eventWith({ userService, appleAuthService }, { "content-type": "application/x-www-form-urlencoded" }, "POST");

		const location = await appleWebEntryHandler(event);

		expect(appleAuthService.exchangeWebAuthorizationCode).not.toHaveBeenCalled();
		expect(userService.tryLinkAppleAccount).not.toHaveBeenCalled();
		expect(userService.findOrCreateAppleUser).not.toHaveBeenCalled();
		expect(replaceUserSession).not.toHaveBeenCalled();
		expect(location).toBe("/login?error=apple_oauth_failed");
	});

	it("handles Apple cancellation POSTs for the active attempt cleanly and clears apple_oauth_flow", async () => {
		cookies({ apple_oauth_flow: "signed-flow-token" });
		readBody.mockResolvedValue({ error: "user_cancelled_authorize", state: "oauth-state-1" });
		const { userService, appleAuthService } = linkServices();
		const event = eventWith({ userService, appleAuthService }, { "content-type": "application/x-www-form-urlencoded" }, "POST");

		const location = await appleWebEntryHandler(event);

		expect(appleAuthService.exchangeWebAuthorizationCode).not.toHaveBeenCalled();
		expect(deleteCookie).toHaveBeenCalledWith(event, "apple_oauth_flow", expect.objectContaining({ path: "/api/auth/appleweb", sameSite: "none", secure: true }));
		expect(location).toContain("/settings?autherror=");
	});

	it("rejects non-form POSTs (including text/plain string bodies) cleanly without throwing or clearing apple_oauth_flow", async () => {
		cookies({ apple_oauth_flow: "signed-flow-token" });
		readBody.mockResolvedValue("plain text body");
		const { userService, appleAuthService } = linkServices();
		const event = eventWith({ userService, appleAuthService }, { "content-type": "text/plain" }, "POST");

		const location = await appleWebEntryHandler(event);

		expect(location).toBe("/login?error=apple_oauth_failed");
		expect(readBody).not.toHaveBeenCalled();
		expect(deleteCookie).not.toHaveBeenCalled();
	});

	it("rejects direct GET requests to /api/auth/appleweb without touching cookies", async () => {
		const { userService, appleAuthService } = linkServices();
		const event = eventWith({ userService, appleAuthService }, {}, "GET");

		const location = await appleWebEntryHandler(event);

		expect(location).toBe("/login?error=apple_oauth_failed");
		expect(deleteCookie).not.toHaveBeenCalled();
		expect(setCookie).not.toHaveBeenCalled();
	});

	// Review pass 5 — Finding 2: interleaved sign-in and link starts never bind the wrong intent.
	it("interleaving /api/auth/applestart and /api/auth/applelink never binds the sign-in redirect to link intent", async () => {
		const realAppleAuthService = new AppleAuthService();
		vi.spyOn(realAppleAuthService, "exchangeWebAuthorizationCode").mockResolvedValue(claims);
		const { userService } = linkServices();
		const cookieJar = attachCookieJar();

		// Tab A starts sign-in and redirects straight to Apple with stateA.
		const signinRedirect = await appleStartHandler(eventWith({ userService, appleAuthService: realAppleAuthService }, {}, "GET"));
		const stateA = new URL(signinRedirect).searchParams.get("state")!;
		expect(stateA).toBeTruthy();

		// Tab B starts a link from Settings, replacing apple_oauth_flow with link intent + stateB.
		requireUserSession.mockResolvedValue({ id: "sess-1", signedInAt: 1000, user: { id: 7 } });
		const linkRedirect = await appleLinkHandler(eventWith({ userService, appleAuthService: realAppleAuthService }, {}, "GET"));
		const stateB = new URL(linkRedirect).searchParams.get("state")!;
		expect(stateB).toBeTruthy();
		expect(stateB).not.toBe(stateA);
		const linkFlowCookie = cookieJar.get("apple_oauth_flow");

		// Tab A's callback returns with stateA: refused cleanly without linking or clearing Tab B's cookie.
		readBody.mockResolvedValue({ code: "code-A", state: stateA });
		const resA = await appleWebEntryHandler(
			eventWith({ userService, appleAuthService: realAppleAuthService }, { "content-type": "application/x-www-form-urlencoded" }, "POST"),
		);
		expect(resA).toBe("/login?error=apple_oauth_failed");
		expect(userService.tryLinkAppleAccount).not.toHaveBeenCalled();
		expect(cookieJar.get("apple_oauth_flow")).toBe(linkFlowCookie);

		// Tab B's callback returns with stateB: succeeds and hands off to /api/auth/applelinkfinish?state=stateB.
		readBody.mockResolvedValue({ code: "code-B", state: stateB });
		const resB = await appleWebEntryHandler(
			eventWith({ userService, appleAuthService: realAppleAuthService }, { "content-type": "application/x-www-form-urlencoded" }, "POST"),
		);
		expect(resB).toBe(`/api/auth/applelinkfinish?state=${encodeURIComponent(stateB)}`);
	});

	// Review pass 5 — Finding 1: an older link finish GET cannot link another attempt's identity.
	it("refuses a mismatched finish state without linking another attempt's identity or clearing its pending cookie", async () => {
		const realAppleAuthService = new AppleAuthService();
		const { userService } = linkServices();
		const cookieJar = attachCookieJar();

		const identityB = { AppleUserId: "apple-sub-B", Email: "b@example.com", EmailVerified: true, IsPrivateEmail: false };
		const pendingB = await realAppleAuthService.createPendingLinkToken(
			7,
			identityB,
			"state-B",
			"id:sess-1|at:1000",
			RUNTIME_SESSION_SECRET,
		);
		cookieJar.set("apple_link_pending", pendingB!);
		requireUserSession.mockResolvedValue({ id: "sess-1", signedInAt: 1000, user: { id: 7 } });

		// Tab A hits finish with ?state=state-A while cookie holds Attempt B's identity.
		getQuery.mockReturnValue({ state: "state-A" });
		const resA = await appleLinkFinish(eventWith({ userService, appleAuthService: realAppleAuthService }, {}, "GET"));
		expect(resA).toContain("autherror");
		expect(userService.tryLinkAppleAccount).not.toHaveBeenCalled();
		// Attempt B's pending cookie was preserved.
		expect(cookieJar.get("apple_link_pending")).toBe(pendingB);

		// Tab B hits finish with ?state=state-B and links Identity B cleanly.
		getQuery.mockReturnValue({ state: "state-B" });
		const resB = await appleLinkFinish(eventWith({ userService, appleAuthService: realAppleAuthService }, {}, "GET"));
		expect(resB).toBe("/settings");
		expect(userService.tryLinkAppleAccount).toHaveBeenCalledWith(7, identityB, 0);
		expect(cookieJar.has("apple_link_pending")).toBe(false);
	});

	// Review pass 5 — Finding 3: signing out and re-signing in to the SAME account invalidates earlier link attempts.
	it("invalidates a started Apple link on sign-out and also rejects it in a new sign-in session for the same account", async () => {
		const realAppleAuthService = new AppleAuthService();
		vi.spyOn(realAppleAuthService, "exchangeWebAuthorizationCode").mockResolvedValue(claims);
		const { userService } = linkServices();
		const cookieJar = attachCookieJar();

		// 1. User 7 starts a link in session 1.
		requireUserSession.mockResolvedValue({ id: "sess-1", signedInAt: 1000, user: { id: 7 } });
		const linkRedirect = await appleLinkHandler(eventWith({ userService, appleAuthService: realAppleAuthService }, {}, "GET"));
		const state = new URL(linkRedirect).searchParams.get("state")!;
		const savedFlowCookie = cookieJar.get("apple_oauth_flow")!;
		expect(savedFlowCookie).toBeTruthy();

		// 2. User 7 signs out: sign-out hook clears apple_oauth_flow and apple_link_pending.
		expect(clearHooks).toHaveLength(1);
		clearHooks[0]!({}, eventWith({ userService, appleAuthService: realAppleAuthService }));
		expect(cookieJar.has("apple_oauth_flow")).toBe(false);
		expect(cookieJar.has("apple_link_pending")).toBe(false);

		// 3. Even if the browser replayed the pre-sign-out flow cookie after User 7
		//    signed back into the SAME account (session 2), applelinkfinish refuses
		//    because the session binding key changed.
		cookieJar.set("apple_oauth_flow", savedFlowCookie);
		readBody.mockResolvedValue({ code: "code-1", state });
		const finishRedirect = await appleWebEntryHandler(
			eventWith({ userService, appleAuthService: realAppleAuthService }, { "content-type": "application/x-www-form-urlencoded" }, "POST"),
		);
		expect(finishRedirect).toBe(`/api/auth/applelinkfinish?state=${encodeURIComponent(state)}`);

		requireUserSession.mockResolvedValue({ id: "sess-2", signedInAt: 2000, user: { id: 7 } });
		getQuery.mockReturnValue({ state });
		const finalRedirect = await appleLinkFinish(eventWith({ userService, appleAuthService: realAppleAuthService }, {}, "GET"));
		expect(finalRedirect).toContain("autherror");
		expect(userService.tryLinkAppleAccount).not.toHaveBeenCalled();
	});

	// Review pass 5 — Finding 4: repeated abandoned starts never grow the Cookie header.
	it("keeps a bounded single cookie across 25 abandoned Apple starts", async () => {
		const realAppleAuthService = new AppleAuthService();
		const { userService } = linkServices();
		const cookieJar = attachCookieJar();
		getQuery.mockReturnValue({ timezone: "Europe/Kyiv" });

		for (let i = 0; i < 25; i++) {
			await appleStartHandler(eventWith({ userService, appleAuthService: realAppleAuthService }, {}, "GET"));
		}

		expect(cookieJar.size).toBe(1);
		expect(cookieJar.has("apple_oauth_flow")).toBe(true);
		const cookieHeaderBytes = [...cookieJar.entries()].map(([k, v]) => `${k}=${v}`).join("; ").length;
		expect(cookieHeaderBytes).toBeLessThan(1024);
	});

	it("finishes the link for the account and session that started it", async () => {
		cookies({ apple_link_pending: "pending-for-7" });
		getQuery.mockReturnValue({ state: "oauth-state-1" });
		requireUserSession.mockResolvedValue({ user: { id: 7 } });
		const { event, userService } = linkServices();

		const location = await appleLinkFinish(event);

		expect(userService.tryLinkAppleAccount).toHaveBeenCalledWith(7, identity, 0);
		expect(deleteCookie).toHaveBeenCalledWith(event, "apple_link_pending", expect.objectContaining({ path: "/api/auth/applelinkfinish" }));
		expect(location).toBe("/settings");
	});

	it("refuses when another account has signed in since the link started", async () => {
		cookies({ apple_link_pending: "pending-for-7" });
		getQuery.mockReturnValue({ state: "oauth-state-1" });
		requireUserSession.mockResolvedValue({ user: { id: 8 } });
		const { event, userService } = linkServices();

		const location = await appleLinkFinish(event);

		expect(userService.tryLinkAppleAccount).not.toHaveBeenCalled();
		expect(location).toContain("autherror");
	});

	it("refuses, and signs nobody in, when the browser has signed out since", async () => {
		cookies({ apple_link_pending: "pending-for-7" });
		getQuery.mockReturnValue({ state: "oauth-state-1" });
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

	it("refuses for an account suspended since the link started", async () => {
		cookies({ apple_link_pending: "pending-for-7" });
		getQuery.mockReturnValue({ state: "oauth-state-1" });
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
				getAccountAccess: vi.fn().mockResolvedValue({ Exists: true, SuspendedUntil: null, SessionVersion: 0 }),
				getUserById: vi.fn().mockResolvedValue({ Id: 7, Password: null }),
				deleteAccount,
			},
			emailService: {
				verifyAccountDeletionToken: vi.fn().mockResolvedValue({ Success: true, Message: "Token valid" }),
			},
			rateLimitService: { consume: vi.fn().mockResolvedValue(allow) },
		};

		const result = await deleteAccountHandler(eventWith(services));

		expect(deleteAccount).toHaveBeenCalledWith(7, { deletionToken: "code-123" });
		expect(result.Success).toBe(false);
		expect(clearUserSession).not.toHaveBeenCalled();
	});
});
