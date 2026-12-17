import { beforeEach, describe, expect, it, vi } from "vitest";
import { resolveLoginError, resolveSettingsAuthError } from "~~/shared/utils/authErrorMessages";

const authorizeRequestDetailed = vi.fn();
const sendRedirect = vi.fn((_event: unknown, location: string) => location);
const replaceUserSession = vi.fn();
// A sign-in replaces the session; merging into one is what this must not do.
const setUserSession = vi.fn();
const deleteCookie = vi.fn();
// The server/utils auto-import reading the SIGNUPS_ENABLED switch.
const signupsEnabledByConfig = vi.fn(() => false);
let queryState: string | undefined;
let expectedLinkState: string | undefined;
let linkUserToken: string | undefined;
let expectedSigninState: string | undefined;
let signupTimezone: string | undefined;

vi.mock("~/utils/authorizeRequest", () => ({ authorizeRequestDetailed }));
vi.stubGlobal("defineOAuthGoogleEventHandler", (handlers: unknown) => handlers);
vi.stubGlobal("sendRedirect", sendRedirect);
vi.stubGlobal("replaceUserSession", replaceUserSession);
vi.stubGlobal("setUserSession", setUserSession);
vi.stubGlobal("getQuery", () => ({ state: queryState }));
vi.stubGlobal("getCookie", (_event: unknown, name: string) => {
	if (name === "google_link_state") return expectedLinkState;
	if (name === "google_link_user") return linkUserToken;
	if (name === "oauth_signup_timezone") return signupTimezone;
	return expectedSigninState;
});
vi.stubGlobal("deleteCookie", deleteCookie);
vi.stubGlobal("signupsEnabledByConfig", signupsEnabledByConfig);

const googleHandler = (await import("~~/server/api/auth/google.get")).default as unknown as {
	onSuccess: (
		event: { context: { container: { resolve: () => unknown } } },
		payload: { user: Record<string, unknown> },
	) => Promise<string>;
	onError: (event: unknown, error: Error) => Promise<string>;
};

describe("Google OAuth endpoint", () => {
	const identity = {
		sub: "g-1",
		email: "provider@example.com",
		email_verified: true,
		name: "Provider User",
	};
	let userService: {
		tryLinkGoogleAccount: ReturnType<typeof vi.fn>;
		findOrCreateGoogleUser: ReturnType<typeof vi.fn>;
	};
	let appleAuthService: { verifyLinkToken: ReturnType<typeof vi.fn> };
	let event: { context: { container: { resolve: () => typeof userService } } };

	beforeEach(() => {
		vi.clearAllMocks();
		signupsEnabledByConfig.mockReturnValue(false);
		queryState = "library-generated-state";
		expectedLinkState = "valid-link-state";
		linkUserToken = "signed-link-user";
		expectedSigninState = undefined;
		signupTimezone = "Asia/Kolkata";
		userService = {
			tryLinkGoogleAccount: vi.fn(),
			findOrCreateGoogleUser: vi.fn(),
		};
		appleAuthService = {
			verifyLinkToken: vi.fn().mockResolvedValue(7),
		};
		event = {
			context: {
				container: { resolve: (name?: string) => name === "appleAuthService" ? appleAuthService : userService },
			},
		};
	});

	it("links a new identity without replacing the authenticated session", async () => {
		authorizeRequestDetailed.mockResolvedValue({ user: { id: 7 }, via: "session", signedInAt: null, sessionMaxAge: null });
		userService.tryLinkGoogleAccount.mockResolvedValue("linked");

		const redirect = await googleHandler.onSuccess(event, { user: identity });

		expect(userService.tryLinkGoogleAccount).toHaveBeenCalledWith(7, {
			GoogleUserId: "g-1",
			Email: "provider@example.com",
			EmailVerified: true,
			Username: "Provider User",
		}, 0);
		expect(replaceUserSession).not.toHaveBeenCalled();
		expect(redirect).toBe("/settings");
	});

	it("refuses to link a Google identity when authorized only by an API key (SEC-3)", async () => {
		authorizeRequestDetailed.mockResolvedValue({ user: { id: 7 }, via: "apiKey", signedInAt: null, sessionMaxAge: null });

		const redirect = await googleHandler.onSuccess(event, { user: identity });

		expect(userService.tryLinkGoogleAccount).not.toHaveBeenCalled();
		expect(replaceUserSession).not.toHaveBeenCalled();
		expect(redirect).toBe("/login?error=google_link_expired");
		expect(resolveLoginError("google_link_expired")).toContain("Google link attempt expired");
	});

	it("returns a non-enumerating linking error and preserves the session on conflicts", async () => {
		authorizeRequestDetailed.mockResolvedValue({ user: { id: 7 }, via: "session", signedInAt: null, sessionMaxAge: null });
		userService.tryLinkGoogleAccount.mockResolvedValue("conflict");

		const redirect = await googleHandler.onSuccess(event, { user: identity });

		expect(replaceUserSession).not.toHaveBeenCalled();
		expect(redirect).toBe("/settings?autherror=link_conflict");
		expect(resolveSettingsAuthError("link_conflict")).toBe("This sign-in method cannot be linked.");
	});

	it("rejects an incomplete link intent instead of falling through to sign-in", async () => {
		authorizeRequestDetailed.mockResolvedValue({ user: { id: 7 }, via: "session", signedInAt: null, sessionMaxAge: null });
		linkUserToken = undefined;
		expectedSigninState = "signin-marker";

		const redirect = await googleHandler.onSuccess(event, { user: identity });

		expect(userService.tryLinkGoogleAccount).not.toHaveBeenCalled();
		expect(replaceUserSession).not.toHaveBeenCalled();
		expect(redirect).toBe("/settings?autherror=google_link_expired");
	});

	it("never turns an expired signed link token into a sign-in", async () => {
		authorizeRequestDetailed.mockResolvedValue({ user: { id: 7 }, via: "session", signedInAt: null, sessionMaxAge: null });
		appleAuthService.verifyLinkToken.mockResolvedValue(null);
		const redirect = await googleHandler.onSuccess(event, { user: identity });
		expect(userService.tryLinkGoogleAccount).not.toHaveBeenCalled();
		expect(userService.findOrCreateGoogleUser).not.toHaveBeenCalled();
		expect(replaceUserSession).not.toHaveBeenCalled();
		expect(redirect).toBe("/settings?autherror=google_link_expired");
	});

	it("rejects linking if a different local account is active on callback", async () => {
		authorizeRequestDetailed.mockResolvedValue({ user: { id: 8 }, via: "session", signedInAt: null, sessionMaxAge: null });

		const redirect = await googleHandler.onSuccess(event, { user: identity });

		expect(appleAuthService.verifyLinkToken).toHaveBeenCalledWith("signed-link-user");
		expect(userService.tryLinkGoogleAccount).not.toHaveBeenCalled();
		expect(redirect).toBe("/settings?autherror=google_link_expired");
	});

	it("rejects sign-in callbacks that did not start in this browser", async () => {
		authorizeRequestDetailed.mockRejectedValue(new Error("not signed in"));
		queryState = "library-generated-state";
		expectedLinkState = undefined;
		linkUserToken = undefined;
		expectedSigninState = undefined;

		const redirect = await googleHandler.onSuccess(event, { user: identity });

		expect(userService.findOrCreateGoogleUser).not.toHaveBeenCalled();
		expect(replaceUserSession).not.toHaveBeenCalled();
		expect(redirect).toBe("/login?error=google_oauth_failed");
	});

	it("creates a session from the user selected by the sign-in service", async () => {
		authorizeRequestDetailed.mockRejectedValue(new Error("not signed in"));
		queryState = "library-generated-state";
		// Starting sign-in clears an abandoned link intent.
		expectedLinkState = undefined;
		linkUserToken = undefined;
		expectedSigninState = "valid-signin-state";
		signupTimezone = undefined;
		userService.findOrCreateGoogleUser.mockResolvedValue({
			Status: "ok",
			UserId: 8,
			Username: "Existing User",
			Email: "local@example.com",
			EmailVerified: true,
		});

		const redirect = await googleHandler.onSuccess(event, { user: identity });

		expect(userService.findOrCreateGoogleUser).toHaveBeenCalledWith(expect.anything(), undefined, false);
		expect(replaceUserSession).toHaveBeenCalledWith(
			event,
			expect.objectContaining({
				user: expect.objectContaining({ id: 8, email: "local@example.com" }),
				secure: { userId: 8 },
			}),
			{ maxAge: 60 * 60 * 24 * 100 },
		);
		expect(redirect).toBe("/dashboard");
	});

	it("clears the signup timezone when the provider reports an error", async () => {
		const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
		try {
			expect(await googleHandler.onError(event, new Error("Provider error"))).toBe("/login?error=google_oauth_failed");
			expect(deleteCookie).toHaveBeenCalledWith(event, "oauth_signup_timezone", expect.objectContaining({ path: "/api/auth/google" }));
		} finally {
			errorLog.mockRestore();
		}
	});

	it("hands the signup switch to the service, which owns the decision to create an account", async () => {
		authorizeRequestDetailed.mockRejectedValue(new Error("not signed in"));
		queryState = "library-generated-state";
		expectedLinkState = undefined;
		linkUserToken = undefined;
		expectedSigninState = "valid-signin-state";
		signupsEnabledByConfig.mockReturnValue(true);
		userService.findOrCreateGoogleUser.mockResolvedValue({ Status: "signups_disabled" });

		const redirect = await googleHandler.onSuccess(event, { user: identity });

		expect(userService.findOrCreateGoogleUser).toHaveBeenCalledWith(expect.anything(), "Asia/Kolkata", true);
		expect(replaceUserSession).not.toHaveBeenCalled();
		expect(redirect).toBe("/login?error=signups_disabled");
		expect(resolveLoginError("signups_disabled")).toBe("Not accepting signups right now.");
	});

	it("explains, without signing in, when the email belongs to an unverified account", async () => {
		authorizeRequestDetailed.mockRejectedValue(new Error("not signed in"));
		expectedLinkState = undefined;
		linkUserToken = undefined;
		expectedSigninState = "valid-signin-state";
		userService.findOrCreateGoogleUser.mockResolvedValue({ Status: "unverified_account" });

		const redirect = await googleHandler.onSuccess(event, { user: identity });

		expect(replaceUserSession).not.toHaveBeenCalled();
		expect(redirect).toBe("/login?error=google_unverified_account");
		const message = resolveLoginError("google_unverified_account");
		expect(message).toContain("An account already uses this email address but has not verified it.");
		expect(message).toContain("sign in the way you usually do, then link Google from Settings on the web");
		// Verifying someone else's account would make the next sign-in merge into it.
		expect(message).toContain("If you did not create it, do not verify it");
	});

	it("uses validated sign-in state even if a session appeared after the flow started", async () => {
		authorizeRequestDetailed.mockResolvedValue({ user: { id: 7 }, via: "session", signedInAt: null, sessionMaxAge: null });
		queryState = "library-generated-state";
		expectedLinkState = undefined;
		linkUserToken = undefined;
		expectedSigninState = "valid-signin-state";
		userService.findOrCreateGoogleUser.mockResolvedValue({
			Status: "ok",
			UserId: 8,
			Username: "Google User",
			Email: "google@example.com",
			EmailVerified: true,
		});

		const redirect = await googleHandler.onSuccess(event, { user: identity });

		expect(userService.tryLinkGoogleAccount).not.toHaveBeenCalled();
		expect(userService.findOrCreateGoogleUser).toHaveBeenCalled();
		// The session that appeared is replaced, so none of its fields carry over.
		expect(replaceUserSession).toHaveBeenCalled();
		expect(setUserSession).not.toHaveBeenCalled();
		expect(redirect).toBe("/dashboard");
	});
});
