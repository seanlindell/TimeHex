import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockAppleTokenService } from "../helpers/mocks";
import { AppleAuthService } from "~~/app/utils/server/services/AppleAuthService";

// The endpoints that authenticate with `requireUserSession` directly
// rather than through `authorizeRequest` — session-only by design, so the
// suspension gate has to be applied by hand and is easy to forget. These tests
// exist so that "suspension stops every request" stays true of them.
//
// Keep this list in step with `grep -rl requireUserSession server/api`: the
// Google one was added by a PR that landed while this branch was in review, and
// it was missed precisely because nothing failed when it wasn't gated.
//
// Note the real `assertAccountActive` is used, not a mock: the thing
// under test is whether these handlers actually call it.

const requireUserSession = vi.fn();
const clearUserSession = vi.fn();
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
vi.stubGlobal("requireUserSession", requireUserSession);
vi.stubGlobal("clearUserSession", clearUserSession);
vi.stubGlobal("sendRedirect", sendRedirect);
vi.stubGlobal("setCookie", setCookie);
vi.stubGlobal("readBody", readBody);
vi.stubGlobal("isGoogleOAuthConfigured", isGoogleOAuthConfigured);
vi.stubGlobal("isAppleWebOAuthConfigured", isAppleWebOAuthConfigured);
vi.stubGlobal("signupsEnabledByConfig", () => true);
vi.stubGlobal("getQuery", () => ({}));
vi.stubGlobal("getCookie", () => undefined);
vi.stubGlobal("deleteCookie", deleteCookie);
vi.stubGlobal("getRequestURL", () => new URL("https://timehex.net/api/auth/applestart"));
vi.stubGlobal("useRuntimeConfig", () => ({
	session: { password: "runtime-config-secret-32-chars-!!" },
	oauth: {
		apple: {
			teamId: "TEAM123",
			keyId: "KEY123",
			privateKey: "PRIVATE_KEY",
			clientId: "net.timehex.web",
			redirectURL: "https://timehex.net/api/auth/appleweb",
		},
	},
}));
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
const clientAuthorizeHandler = (await import("~~/server/api/auth/clientauthorize.post")).default as unknown as (
	event: unknown,
) => Promise<{ Success: boolean }>;

const appleAuthService = { createLinkToken: vi.fn(), createFlowToken: vi.fn() };
const apiKeyService = { createApiKey: vi.fn() };
const clientAuthorizationService = { authorizeClient: vi.fn() };
const rateLimitService = { consume: vi.fn() };

function eventFor(suspendedUntil: number | null) {
	const userService = { getAccountAccess: vi.fn().mockResolvedValue({ Exists: true, SuspendedUntil: suspendedUntil, SessionVersion: 0 }) };
	const services: Record<string, unknown> = { userService, appleAuthService, apiKeyService, clientAuthorizationService, rateLimitService };

	return { context: { container: { resolve: (name: string) => services[name] } } };
}

describe("the suspension gate on session-only endpoints", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.stubEnv("NUXT_SESSION_PASSWORD", undefined);
		vi.stubGlobal("getQuery", () => ({}));
		vi.stubGlobal("getCookie", () => undefined);
		requireUserSession.mockResolvedValue({ user: { id: 7 } });
		readBody.mockResolvedValue({ name: "laptop", permission: "edit" });
		appleAuthService.createLinkToken.mockResolvedValue("signed-user-7");
		appleAuthService.createFlowToken.mockResolvedValue("signed-flow-7");
		apiKeyService.createApiKey.mockResolvedValue({ Id: 1, Key: "k" });
		clientAuthorizationService.authorizeClient.mockResolvedValue({ Success: true, Message: "Client approved", Authorization: { Code: "c", ExpiresAt: 1 } });
		rateLimitService.consume.mockResolvedValue({ Allowed: true });
	});

	afterEach(() => {
		vi.unstubAllEnvs();
	});

	it("passes the browser timezone through Apple's cross-site callback", async () => {
		vi.stubGlobal("getQuery", () => ({ timezone: "Europe/Kyiv" }));
		const realAppleAuthService = new AppleAuthService();
		const findOrCreateAppleUser = vi.fn().mockResolvedValue({ Status: "signups_disabled" });
		const event = {
			context: {
				container: {
					resolve: (name: string) => name === "appleAuthService"
						? realAppleAuthService
						: name === "appleTokenService" ? mockAppleTokenService() : { findOrCreateAppleUser },
				},
			},
		};

		const redirectUrl = await appleStartHandler(event);
		const parsedUrl = new URL(redirectUrl);
		const state = parsedUrl.searchParams.get("state")!;
		expect(parsedUrl.origin + parsedUrl.pathname).toBe("https://appleid.apple.com/auth/authorize");
		expect(setCookie).toHaveBeenCalledWith(event, "apple_oauth_flow", expect.any(String), expect.objectContaining({
			path: "/api/auth/appleweb", secure: true, sameSite: "none", httpOnly: true, maxAge: 600,
		}));

		const mintedFlowCookie = setCookie.mock.calls.find((call) => call[1] === "apple_oauth_flow")?.[2] as string;
		const verifiedFlow = await realAppleAuthService.verifyFlowToken(mintedFlowCookie, state, "runtime-config-secret-32-chars-!!");
		expect(verifiedFlow).toEqual({ Intent: "signin", State: state, Timezone: "Europe/Kyiv" });

		await appleWebHandler.onSuccess(event as never, {
			flow: verifiedFlow!,
			user: undefined,
			payload: { sub: "apple-kyiv", email: "kyiv@example.com", email_verified: true },
			clientId: "net.timehex.web",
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

	// An approval on /connect mints a key just the same, once the extension
	// exchanges it.
	it("stops a suspended user approving a browser extension", async () => {
		const error = await clientAuthorizeHandler(eventFor(Date.now() + 60_000)).catch((e: MockHttpError) => e);

		expect(error).toBeInstanceOf(MockHttpError);
		expect((error as MockHttpError).statusCode).toBe(403);
		expect(clientAuthorizationService.authorizeClient).not.toHaveBeenCalled();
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
		expect(appleAuthService.createFlowToken).not.toHaveBeenCalled();
		expect(setCookie).not.toHaveBeenCalled();
	});

	// A deleted account's other sessions keep their sealed cookie; the gate is
	// what stops them minting a key or linking a provider to a missing row.
	it("stops a deleted account's session on each of them, clearing its cookie", async () => {
		const deleted = () => ({
			context: {
				container: {
					resolve: (name: string) => ({
						userService: { getAccountAccess: vi.fn().mockResolvedValue({ Exists: false }) },
						appleAuthService,
						apiKeyService,
					} as Record<string, unknown>)[name],
				},
			},
		});

		const handlers = [newApiKeyHandler, googleLinkHandler, appleLinkHandler, clientAuthorizeHandler] as Array<(event: unknown) => Promise<unknown>>;
		for (const handler of handlers) {
			const error = await handler(deleted()).catch((e: MockHttpError) => e);
			expect(error).toBeInstanceOf(MockHttpError);
			expect((error as MockHttpError).statusCode).toBe(401);
			expect((error as MockHttpError).data).toMatchObject({ code: "account_deleted" });
		}
		expect(clearUserSession).toHaveBeenCalledTimes(handlers.length);
		expect(apiKeyService.createApiKey).not.toHaveBeenCalled();
		expect(clientAuthorizationService.authorizeClient).not.toHaveBeenCalled();
		expect(appleAuthService.createLinkToken).not.toHaveBeenCalled();
		expect(appleAuthService.createFlowToken).not.toHaveBeenCalled();
	});

	it("lets an unsuspended user through each of them", async () => {
		expect(await newApiKeyHandler(eventFor(null))).toMatchObject({ Success: true });
		expect(apiKeyService.createApiKey).toHaveBeenCalledWith(7, "laptop", "edit", 0);

		const appleRedirect = await appleLinkHandler(eventFor(null));
		expect(appleRedirect).toContain("https://appleid.apple.com/auth/authorize");
		expect(appleAuthService.createFlowToken).toHaveBeenCalledWith(
			expect.objectContaining({ Intent: "link", UserId: 7 }),
			300,
			expect.any(String),
		);

		await googleLinkHandler(eventFor(null));
		expect(appleAuthService.createLinkToken).toHaveBeenCalledTimes(1);

		readBody.mockResolvedValue({ codeChallenge: "challenge", clientName: "Firefox" });
		expect(await clientAuthorizeHandler(eventFor(null))).toMatchObject({ Success: true });
		expect(clientAuthorizationService.authorizeClient).toHaveBeenCalledWith(7, 0, "challenge", "Firefox");
	});

	// The link token is good for five minutes, so a suspension can land after the
	// flow started. Apple's callback is a cross-site form_post with no session
	// cookie, so unlike Google's callback there is no authorizeRequest here to
	// catch it -- the completion has to recheck by user id.
	describe("the Apple link callback, where the gate can go stale mid-flow", () => {
		const claims = { sub: "apple-sub-1", email: "s@example.com", email_verified: true };
		const linkFlow = { Intent: "link" as const, State: "oauth-state-1", UserId: 7, SessionKey: null };

		function callbackEventFor(suspendedUntil: number | null) {
			const userService = {
				getActiveSuspension: vi.fn().mockResolvedValue(suspendedUntil),
				tryLinkAppleAccount: vi.fn().mockResolvedValue("linked"),
			};
			const services: Record<string, unknown> = {
				userService,
				appleTokenService: mockAppleTokenService(),
				appleAuthService: {
					createPendingLinkToken: vi.fn().mockResolvedValue("pending-for-7"),
				},
			};

			return {
				event: { context: { container: { resolve: (name: string) => services[name] } } },
				userService,
			};
		}

		it("refuses to complete a link for an account suspended since it began", async () => {
			const { event, userService } = callbackEventFor(Date.now() + 60_000);

			const redirect = await appleWebHandler.onSuccess(event as never, { flow: linkFlow, user: undefined, payload: claims, clientId: "net.timehex.web" });

			expect(userService.tryLinkAppleAccount).not.toHaveBeenCalled();
			expect(redirect).toContain("autherror");
		});

		// The link itself is made by /api/auth/applelinkfinish, which checks the
		// suspension again (test/endpoints/AuthTokens.test.ts).
		it("hands an unsuspended account on to the finish step", async () => {
			const { event, userService } = callbackEventFor(null);

			const redirect = await appleWebHandler.onSuccess(event as never, { flow: linkFlow, user: undefined, payload: claims, clientId: "net.timehex.web" });

			expect(userService.tryLinkAppleAccount).not.toHaveBeenCalled();
			expect(redirect).toBe("/api/auth/applelinkfinish?state=oauth-state-1");
		});
	});
});
