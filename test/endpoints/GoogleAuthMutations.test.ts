import { beforeEach, describe, expect, it, vi } from "vitest";

const authorizeRequest = vi.fn();
const requireUserSession = vi.fn();
const sendRedirect = vi.fn((_event: unknown, location: string) => location);
const setCookie = vi.fn();
const deleteCookie = vi.fn();
const isGoogleOAuthConfigured = vi.fn();
let timezone: unknown;

// `googlelink` gained the named suspension gate; these tests are about the
// OAuth state cookies, so it is stubbed to a pass-through here and covered
// for real in SuspensionGate.test.ts.
vi.mock("~/utils/authorizeRequest", () => ({
	default: authorizeRequest,
	assertAccountNotSuspended: vi.fn(),
}));
vi.stubGlobal("defineEventHandler", (handler: unknown) => handler);
vi.stubGlobal("requireUserSession", requireUserSession);
vi.stubGlobal("sendRedirect", sendRedirect);
vi.stubGlobal("setCookie", setCookie);
vi.stubGlobal("deleteCookie", deleteCookie);
vi.stubGlobal("getQuery", () => ({ timezone }));
vi.stubGlobal("isGoogleOAuthConfigured", isGoogleOAuthConfigured);

const googleLinkHandler = (await import("~~/server/api/auth/googlelink.get")).default as unknown as (
	event: unknown,
) => Promise<string>;
const googleStartHandler = (await import("~~/server/api/auth/googlestart.get")).default as unknown as (
	event: unknown,
) => Promise<string>;
const googleUnlinkHandler = (await import("~~/server/api/auth/googleunlink.post")).default as unknown as (
	event: { context: { container: { resolve: () => unknown } } },
) => Promise<{ Success: boolean; Message: string }>;

describe("Google auth state-changing endpoints", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		timezone = "Asia/Kolkata";
	});

	it.each([undefined, "", " ", ["Asia/Kolkata", "Europe/Kyiv"], "Mars/Olympus", "+05:30", "A".repeat(101)].map((value) => ({ value })))(
		"clears the old signup preference when timezone is $value",
		async ({ value }) => {
			timezone = value;
			isGoogleOAuthConfigured.mockReturnValue(true);
			const event = {};
			expect(await googleStartHandler(event)).toBe("/api/auth/google");
			expect(setCookie).not.toHaveBeenCalledWith(event, "oauth_signup_timezone", expect.anything(), expect.anything());
			expect(deleteCookie).toHaveBeenCalledWith(event, "oauth_signup_timezone", expect.objectContaining({ path: "/api/auth/google" }));
		},
	);

	it("starts linking with a short-lived HttpOnly OAuth state cookie", async () => {
		requireUserSession.mockResolvedValue({ user: { id: 7 } });
		isGoogleOAuthConfigured.mockReturnValue(true);
		const appleAuthService = { createLinkToken: vi.fn().mockResolvedValue("signed-user-7") };
		const event = { context: { container: { resolve: () => appleAuthService } } };

		const redirect = await googleLinkHandler(event);
		expect(deleteCookie).toHaveBeenCalledWith(event, "google_signin_state", { path: "/" });
		expect(redirect).toBe("/api/auth/google");
		expect(setCookie).toHaveBeenCalledWith(
			expect.anything(),
			"google_link_state",
			expect.any(String),
			expect.objectContaining({ httpOnly: true, sameSite: "lax", maxAge: 600 }),
		);
		expect(setCookie).toHaveBeenCalledWith(
			event,
			"google_link_user",
			"signed-user-7",
			expect.objectContaining({ httpOnly: true, sameSite: "lax", maxAge: 600 }),
		);
	});

	it("starts sign-in with a separate short-lived OAuth state cookie", async () => {
		isGoogleOAuthConfigured.mockReturnValue(true);

		const redirect = await googleStartHandler({});
		expect(deleteCookie).toHaveBeenCalledWith({}, "google_link_state", { path: "/" });
		expect(deleteCookie).toHaveBeenCalledWith({}, "google_link_user", { path: "/" });
		expect(redirect).toBe("/api/auth/google");
		expect(setCookie).toHaveBeenCalledWith(
			expect.anything(),
			"google_signin_state",
			expect.any(String),
			expect.objectContaining({ httpOnly: true, sameSite: "lax", maxAge: 600, path: "/" }),
		);
		expect(setCookie).toHaveBeenCalledWith(
			{},
			"oauth_signup_timezone",
			"Asia/Kolkata",
			expect.objectContaining({ httpOnly: true, sameSite: "lax", maxAge: 600, path: "/api/auth/google" }),
		);
	});

	it("refuses to unlink Google when it is the account's only login method", async () => {
		authorizeRequest.mockResolvedValue({ id: 7 });
		const userService = {
			getUserById: vi.fn().mockResolvedValue({ Password: null, AppleId: null, GoogleId: "g-1" }),
			unlinkGoogleAccount: vi.fn(),
		};
		const event = { context: { container: { resolve: () => userService } } };

		const result = await googleUnlinkHandler(event);

		expect(result).toMatchObject({ Success: false, Message: "Cannot unlink only login method" });
		expect(userService.unlinkGoogleAccount).not.toHaveBeenCalled();
	});

	it("unlinks Google through POST when another login method remains", async () => {
		authorizeRequest.mockResolvedValue({ id: 7 });
		const userService = {
			getUserById: vi.fn().mockResolvedValue({ Password: "hash", AppleId: null, GoogleId: "g-1" }),
			unlinkGoogleAccount: vi.fn().mockResolvedValue(true),
		};
		const event = { context: { container: { resolve: () => userService } } };

		const result = await googleUnlinkHandler(event);

		expect(result).toMatchObject({ Success: true });
		expect(userService.unlinkGoogleAccount).toHaveBeenCalledWith(7);
	});

	it("treats an already-unlinked Google account as an idempotent success", async () => {
		authorizeRequest.mockResolvedValue({ id: 7 });
		const userService = {
			getUserById: vi.fn().mockResolvedValue({ Password: null, AppleId: null, GoogleId: null }),
			unlinkGoogleAccount: vi.fn(),
		};
		const event = { context: { container: { resolve: () => userService } } };

		const result = await googleUnlinkHandler(event);

		expect(result).toMatchObject({ Success: true, Message: "Google account already unlinked" });
		expect(userService.unlinkGoogleAccount).not.toHaveBeenCalled();
	});

	it("reports when the Google unlink update loses a deletion race", async () => {
		authorizeRequest.mockResolvedValue({ id: 7 });
		const userService = {
			getUserById: vi.fn().mockResolvedValue({ Password: "hash", AppleId: null, GoogleId: "g-1" }),
			unlinkGoogleAccount: vi.fn().mockResolvedValue(false),
		};
		const event = { context: { container: { resolve: () => userService } } };

		const result = await googleUnlinkHandler(event);

		expect(result).toMatchObject({ Success: false, Message: "Google account could not be unlinked" });
	});
});
