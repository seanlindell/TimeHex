import { beforeEach, describe, expect, it, vi } from "vitest";

const authorizeRequest = vi.fn();
const sendRedirect = vi.fn((_event: unknown, location: string) => location);
const setUserSession = vi.fn();
const deleteCookie = vi.fn();
// The server/utils auto-import that decides whether a new account may be created.
const areSignupsOpen = vi.fn(async (_event: unknown) => false);
let queryState: string | undefined;
let expectedLinkState: string | undefined;
let linkUserToken: string | undefined;
let expectedSigninState: string | undefined;

vi.mock("~/utils/authorizeRequest", () => ({ default: authorizeRequest }));
vi.stubGlobal("defineOAuthGoogleEventHandler", (handlers: unknown) => handlers);
vi.stubGlobal("sendRedirect", sendRedirect);
vi.stubGlobal("setUserSession", setUserSession);
vi.stubGlobal("getQuery", () => ({ state: queryState }));
vi.stubGlobal("getCookie", (_event: unknown, name: string) => {
	if (name === "google_link_state") return expectedLinkState;
	if (name === "google_link_user") return linkUserToken;
	return expectedSigninState;
});
vi.stubGlobal("deleteCookie", deleteCookie);
vi.stubGlobal("areSignupsOpen", areSignupsOpen);

const googleHandler = (await import("~~/server/api/auth/google.get")).default as unknown as {
	onSuccess: (
		event: { context: { container: { resolve: () => unknown } } },
		payload: { user: Record<string, unknown> },
	) => Promise<string>;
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
		areSignupsOpen.mockResolvedValue(false);
		queryState = "valid-link-state";
		expectedLinkState = "valid-link-state";
		linkUserToken = "signed-link-user";
		expectedSigninState = undefined;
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
		authorizeRequest.mockResolvedValue({ id: 7 });
		userService.tryLinkGoogleAccount.mockResolvedValue("linked");

		const redirect = await googleHandler.onSuccess(event, { user: identity });

		expect(userService.tryLinkGoogleAccount).toHaveBeenCalledWith(7, {
			GoogleUserId: "g-1",
			Email: "provider@example.com",
			EmailVerified: true,
			Username: "Provider User",
		});
		expect(setUserSession).not.toHaveBeenCalled();
		expect(redirect).toBe("/settings");
	});

	it("returns a non-enumerating linking error and preserves the session on conflicts", async () => {
		authorizeRequest.mockResolvedValue({ id: 7 });
		userService.tryLinkGoogleAccount.mockResolvedValue("conflict");

		const redirect = await googleHandler.onSuccess(event, { user: identity });

		expect(setUserSession).not.toHaveBeenCalled();
		expect(decodeURIComponent(redirect)).toBe("/settings?autherror=This sign-in method cannot be linked");
	});

	it("rejects an authenticated callback when the link state does not match", async () => {
		authorizeRequest.mockResolvedValue({ id: 7 });
		queryState = "attacker-state";
		expectedLinkState = "victim-state";

		const redirect = await googleHandler.onSuccess(event, { user: identity });

		expect(userService.tryLinkGoogleAccount).not.toHaveBeenCalled();
		expect(setUserSession).not.toHaveBeenCalled();
		expect(redirect).toContain("/settings?autherror=Google link attempt expired");
	});

	it("rejects linking if a different local account is active on callback", async () => {
		authorizeRequest.mockResolvedValue({ id: 8 });

		const redirect = await googleHandler.onSuccess(event, { user: identity });

		expect(appleAuthService.verifyLinkToken).toHaveBeenCalledWith("signed-link-user");
		expect(userService.tryLinkGoogleAccount).not.toHaveBeenCalled();
		expect(redirect).toContain("/settings?autherror=Google link attempt expired");
	});

	it("rejects sign-in callbacks that did not start in this browser", async () => {
		authorizeRequest.mockRejectedValue(new Error("not signed in"));
		queryState = "attacker-state";
		expectedLinkState = undefined;
		expectedSigninState = undefined;

		const redirect = await googleHandler.onSuccess(event, { user: identity });

		expect(userService.findOrCreateGoogleUser).not.toHaveBeenCalled();
		expect(setUserSession).not.toHaveBeenCalled();
		expect(redirect).toBe("/login?error=google_oauth_failed");
	});

	it("creates a session from the user selected by the sign-in service", async () => {
		authorizeRequest.mockRejectedValue(new Error("not signed in"));
		queryState = "valid-signin-state";
		// An abandoned link attempt must not poison a later sign-in flow.
		expectedLinkState = "stale-link-state";
		expectedSigninState = "valid-signin-state";
		userService.findOrCreateGoogleUser.mockResolvedValue({
			Status: "ok",
			UserId: 8,
			Username: "Existing User",
			Email: "local@example.com",
			EmailVerified: true,
		});

		const redirect = await googleHandler.onSuccess(event, { user: identity });

		expect(setUserSession).toHaveBeenCalledWith(
			event,
			expect.objectContaining({
				user: expect.objectContaining({ id: 8, email: "local@example.com" }),
				secure: { userId: 8 },
			}),
			{ maxAge: 60 * 60 * 24 * 100 },
		);
		expect(redirect).toBe("/dashboard");
	});

	it("lets the signup gate, not the environment, decide whether sign-in may create an account", async () => {
		authorizeRequest.mockRejectedValue(new Error("not signed in"));
		queryState = "valid-signin-state";
		expectedLinkState = undefined;
		expectedSigninState = "valid-signin-state";
		areSignupsOpen.mockResolvedValue(true);
		userService.findOrCreateGoogleUser.mockResolvedValue({ Status: "signups_disabled" });

		const redirect = await googleHandler.onSuccess(event, { user: identity });

		expect(areSignupsOpen).toHaveBeenCalledWith(event);
		expect(userService.findOrCreateGoogleUser).toHaveBeenCalledWith(expect.anything(), expect.any(String), true);
		expect(setUserSession).not.toHaveBeenCalled();
		expect(redirect).toBe("/login?error=Not accepting signups right now.");
	});

	it("uses validated sign-in state even if a session appeared after the flow started", async () => {
		authorizeRequest.mockResolvedValue({ id: 7 });
		queryState = "valid-signin-state";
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
		expect(setUserSession).toHaveBeenCalled();
		expect(redirect).toBe("/dashboard");
	});
});
