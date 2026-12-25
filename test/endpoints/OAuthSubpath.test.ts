import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isAppleWebOAuthConfigured } from "~~/server/utils/integrations";

const sendRedirect = vi.fn((_event: unknown, location: string) => location);
const setCookie = vi.fn();
const deleteCookie = vi.fn();
const getCookie = vi.fn();
const getQuery = vi.fn<() => Record<string, unknown>>(() => ({}));
const requireUserSession = vi.fn();
const assertAccountActive = vi.fn();
const authorizeRequestDetailed = vi.fn();
const isGoogleOAuthConfigured = vi.fn(() => true);
const isAppleWebOAuthConfiguredMock = vi.fn(() => true);

let baseURL = "/timehex/";

vi.mock("~/utils/authorizeRequest", () => ({
	assertAccountActive,
	authorizeRequestDetailed,
	getSessionStanding: vi.fn(),
	sessionVersionOf: () => 0,
}));
vi.stubGlobal("defineEventHandler", (handler: unknown) => handler);
vi.stubGlobal("defineOAuthGoogleEventHandler", (handlers: unknown) => handlers);
vi.stubGlobal("sendRedirect", sendRedirect);
vi.stubGlobal("setCookie", setCookie);
vi.stubGlobal("deleteCookie", deleteCookie);
vi.stubGlobal("getCookie", getCookie);
vi.stubGlobal("getQuery", getQuery);
vi.stubGlobal("requireUserSession", requireUserSession);
vi.stubGlobal("isGoogleOAuthConfigured", isGoogleOAuthConfigured);
vi.stubGlobal("isAppleWebOAuthConfigured", isAppleWebOAuthConfiguredMock);
vi.stubGlobal("getRequestURL", () => new URL("https://example.com/timehex/api/auth/applestart"));
vi.stubGlobal("useRuntimeConfig", () => ({
	app: { baseURL },
	session: { password: "runtime-config-session-secret-32!!" },
	oauth: {
		apple: {
			teamId: "TEAM123",
			keyId: "KEY123",
			privateKey: "PRIVATE_KEY",
			clientId: "net.timehex.web",
			redirectURL: "https://example.com/timehex/api/auth/appleweb",
		},
	},
}));

const googleStart = (await import("~~/server/api/auth/googlestart.get")).default as unknown as (event: unknown) => Promise<string>;
const googleLink = (await import("~~/server/api/auth/googlelink.get")).default as unknown as (event: unknown) => Promise<string>;
const appleStart = (await import("~~/server/api/auth/applestart.get")).default as unknown as (event: unknown) => Promise<string>;
const appleLink = (await import("~~/server/api/auth/applelink.get")).default as unknown as (event: unknown) => Promise<string>;
const appleWeb = (await import("~~/server/api/auth/appleweb")).default as unknown as (event: unknown) => Promise<string>;

describe("OAuth subpath redirects and cookie paths (PLAT-3)", () => {
	const appleAuthService = {
		createLinkToken: vi.fn(),
		createFlowToken: vi.fn(),
	};
	const event = {
		method: "GET",
		headers: new Headers(),
		context: { container: { resolve: () => appleAuthService } },
	};

	beforeEach(() => {
		vi.clearAllMocks();
		baseURL = "/timehex/";
		getQuery.mockReturnValue({ timezone: "America/New_York" });
		isGoogleOAuthConfigured.mockReturnValue(true);
		isAppleWebOAuthConfiguredMock.mockReturnValue(true);
		requireUserSession.mockResolvedValue({ user: { id: 7 }, signedInAt: 1000 });
		assertAccountActive.mockResolvedValue(undefined);
		appleAuthService.createLinkToken.mockResolvedValue("link-token");
		appleAuthService.createFlowToken.mockResolvedValue("flow-token");
	});

	afterEach(() => {
		vi.unstubAllEnvs();
	});

	it("prefixes Google start redirects and timezone cookie path with app.baseURL", async () => {
		const redirect = await googleStart(event);

		expect(redirect).toBe("/timehex/api/auth/google");
		expect(setCookie).toHaveBeenCalledWith(
			event,
			"oauth_signup_timezone",
			"America/New_York",
			expect.objectContaining({ path: "/timehex/api/auth/google" }),
		);
	});

	it("prefixes Google unconfigured and link redirects with app.baseURL", async () => {
		isGoogleOAuthConfigured.mockReturnValue(false);
		expect(await googleStart(event)).toBe("/timehex/login?error=google_oauth_failed");
		expect(await googleLink(event)).toBe("/timehex/settings?autherror=google_not_configured");

		isGoogleOAuthConfigured.mockReturnValue(true);
		expect(await googleLink(event)).toBe("/timehex/api/auth/google");
	});

	it("prefixes Apple flow and pending cookie paths and local redirects with app.baseURL", async () => {
		const appleRedirect = await appleStart(event);
		expect(appleRedirect).toContain("https://appleid.apple.com/auth/authorize");
		expect(deleteCookie).toHaveBeenCalledWith(
			event,
			"apple_link_pending",
			expect.objectContaining({ path: "/timehex/api/auth/applelinkfinish" }),
		);
		expect(setCookie).toHaveBeenCalledWith(
			event,
			"apple_oauth_flow",
			"flow-token",
			expect.objectContaining({ path: "/timehex/api/auth/appleweb" }),
		);

		expect(await appleWeb(event)).toBe("/timehex/login?error=apple_oauth_failed");
	});

	it("refuses Apple OAuth locally when only four of the five Apple web keys are set (PLAT-11)", async () => {
		vi.stubEnv("NUXT_OAUTH_APPLE_CLIENT_ID", "net.timehex.web");
		vi.stubEnv("NUXT_OAUTH_APPLE_TEAM_ID", "TEAM123");
		vi.stubEnv("NUXT_OAUTH_APPLE_KEY_ID", "KEY123");
		vi.stubEnv("NUXT_OAUTH_APPLE_PRIVATE_KEY", "PRIVATE_KEY");
		vi.stubEnv("NUXT_OAUTH_APPLE_REDIRECT_URL", "");

		expect(isAppleWebOAuthConfigured()).toBe(false);
		isAppleWebOAuthConfiguredMock.mockImplementation(() => isAppleWebOAuthConfigured());

		expect(await appleStart(event)).toBe("/timehex/login?error=apple_oauth_failed");
		expect(await appleLink(event)).toBe("/timehex/settings?autherror=apple_not_configured");
		expect(appleAuthService.createFlowToken).not.toHaveBeenCalled();
	});
});
