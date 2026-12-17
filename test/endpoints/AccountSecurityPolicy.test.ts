import { beforeEach, describe, expect, it, vi } from "vitest";

// Issue #287, the account security policy: a password reset or change ends
// other sessions (the session version), an in-app password change, the
// password rule, and a required Apple nonce. The real `authorizeRequest` runs
// here; only the Nitro auto-imports are stubbed.

const requireUserSession = vi.fn();
const clearUserSession = vi.fn();
const setUserSession = vi.fn();
const readBody = vi.fn();
const verifyPassword = vi.fn();
const hashPassword = vi.fn(async (password: string) => `hash(${password})`);
const fetchHooks: Array<(session: unknown, event: unknown) => Promise<void>> = [];

class MockHttpError extends Error {
	statusCode: number;
	data: unknown;
	constructor(input: { statusCode: number; statusMessage: string; data?: unknown }) {
		super(input.statusMessage);
		this.statusCode = input.statusCode;
		this.data = input.data;
	}
}

vi.stubGlobal("defineEventHandler", (handler: unknown) => handler);
vi.stubGlobal("defineNitroPlugin", (plugin: () => void) => plugin);
vi.stubGlobal("sessionHooks", {
	hook: (name: string, fn: (session: unknown, event: unknown) => Promise<void>) => {
		if (name === "fetch") fetchHooks.push(fn);
	},
});
vi.stubGlobal("requireUserSession", requireUserSession);
vi.stubGlobal("clearUserSession", clearUserSession);
vi.stubGlobal("setUserSession", setUserSession);
vi.stubGlobal("readBody", readBody);
vi.stubGlobal("verifyPassword", verifyPassword);
vi.stubGlobal("hashPassword", hashPassword);
vi.stubGlobal("getClientIp", () => "203.0.113.9");
vi.stubGlobal("areSignupsOpen", async () => true);
vi.stubGlobal("verifyTurnstileIfConfigured", async () => true);
vi.stubGlobal("createError", (input: { statusCode: number; statusMessage: string; data?: unknown }) => new MockHttpError(input));

const { default: authorizeRequest } = await import("~/utils/authorizeRequest");
const changePasswordHandler = (await import("~~/server/api/user/changePassword.post")).default as unknown as (
	event: unknown,
) => Promise<{ Success: boolean; Message: string }>;
const signupHandler = (await import("~~/server/api/auth/signup.post")).default as unknown as (
	event: unknown,
) => Promise<{ Success: boolean; Message: string }>;
const completeResetHandler = (await import("~~/server/api/email/completeResetPassword.post")).default as unknown as (
	event: unknown,
) => Promise<{ Success: boolean; Message: string }>;
const appleHandler = (await import("~~/server/api/auth/apple.post")).default as unknown as (
	event: unknown,
) => Promise<{ Success: boolean; Message: string }>;
const newApiKeyHandler = (await import("~~/server/api/user/newApiKey.post")).default as unknown as (
	event: unknown,
) => Promise<{ Success: boolean; Message: string }>;
const { CredentialSupersededError } = await import("~/utils/server/services/interfaces/IApiKeyService");
const sessionStandingPlugin = (await import("~~/server/plugins/03.sessionStanding")).default as unknown as () => void;
sessionStandingPlugin();

let services: Record<string, unknown>;
const getAccountAccess = vi.fn();
const getUserById = vi.fn();
const changePassword = vi.fn();
const consume = vi.fn();
const completePasswordReset = vi.fn();
const verifyIdentityToken = vi.fn();
const createApiKey = vi.fn();

const eventWith = (headers: Record<string, string> = {}) => ({
	method: "POST",
	headers: new Headers(headers),
	context: { container: { resolve: (name: string) => services[name] } },
});

beforeEach(() => {
	vi.clearAllMocks();
	getAccountAccess.mockResolvedValue({ Exists: true, SuspendedUntil: null, SessionVersion: 0 });
	getUserById.mockResolvedValue({ Id: 7, Password: "stored-hash" });
	consume.mockResolvedValue({ Allowed: true, RetryAfterSeconds: 0 });
	verifyPassword.mockResolvedValue(true);
	changePassword.mockResolvedValue(4);
	services = {
		userService: { getAccountAccess, getUserById, changePassword },
		rateLimitService: { consume },
		passwordResetService: { completePasswordReset },
		appleAuthService: { verifyIdentityToken },
		apiKeyService: {
			createApiKey,
			authenticateApiKey: vi.fn().mockResolvedValue({
				id: 7, name: "sean", email: "sean@example.com", emailVerified: true, permission: "edit", suspendedUntil: null,
			}),
		},
	};
});

describe("the session version (#287, SEC-11)", () => {
	const session = (extra: Record<string, unknown> = {}) => ({
		user: { id: 7, username: "sean", email: "sean@example.com", emailVerified: true },
		...extra,
	});

	it("lets through a session stamped with the account's current version", async () => {
		getAccountAccess.mockResolvedValue({ Exists: true, SuspendedUntil: null, SessionVersion: 3 });
		requireUserSession.mockResolvedValue(session({ sessionVersion: 3 }));

		await expect(authorizeRequest(eventWith() as never)).resolves.toMatchObject({ id: 7 });
		expect(clearUserSession).not.toHaveBeenCalled();
	});

	it("reads a cookie from before the field as version 0, so it lives until the first reset", async () => {
		requireUserSession.mockResolvedValue(session());
		await expect(authorizeRequest(eventWith() as never)).resolves.toMatchObject({ id: 7 });

		getAccountAccess.mockResolvedValue({ Exists: true, SuspendedUntil: null, SessionVersion: 1 });
		await expect(authorizeRequest(eventWith() as never)).rejects.toMatchObject({
			statusCode: 401,
			data: { code: "session_revoked" },
		});
	});

	it("ends a session a reset or change has superseded: 401, and the cookie is cleared", async () => {
		getAccountAccess.mockResolvedValue({ Exists: true, SuspendedUntil: null, SessionVersion: 2 });
		requireUserSession.mockResolvedValue(session({ sessionVersion: 1 }));

		await expect(authorizeRequest(eventWith() as never)).rejects.toMatchObject({
			statusCode: 401,
			data: { code: "session_revoked" },
		});
		expect(clearUserSession).toHaveBeenCalledTimes(1);
	});

	it("does not consult the session version for an API key", async () => {
		getAccountAccess.mockResolvedValue({ Exists: true, SuspendedUntil: null, SessionVersion: 9 });

		await expect(authorizeRequest(eventWith({ Authorization: "key" }) as never)).resolves.toMatchObject({ id: 7 });
		expect(getAccountAccess).not.toHaveBeenCalled();
	});

	describe("when the page asks who is signed in", () => {
		const fetchHook = () => fetchHooks[0]!;

		it("signs the browser out when its session was ended", async () => {
			getAccountAccess.mockResolvedValue({ Exists: true, SuspendedUntil: null, SessionVersion: 2 });

			await expect(fetchHook()(session({ sessionVersion: 1 }), eventWith())).rejects.toMatchObject({
				statusCode: 401,
				data: { code: "session_revoked" },
			});
			expect(clearUserSession).toHaveBeenCalledTimes(1);
		});

		it("signs the browser out when its account was deleted", async () => {
			getAccountAccess.mockResolvedValue({ Exists: false });

			await expect(fetchHook()(session(), eventWith())).rejects.toMatchObject({ data: { code: "account_deleted" } });
		});

		it("leaves a current session, and a suspended one, alone", async () => {
			getAccountAccess.mockResolvedValue({ Exists: true, SuspendedUntil: Date.now() + 60_000, SessionVersion: 0 });

			await expect(fetchHook()(session(), eventWith())).resolves.toBeUndefined();
			expect(clearUserSession).not.toHaveBeenCalled();
		});

		it("does nothing for a visitor with no session", async () => {
			await expect(fetchHook()({}, eventWith())).resolves.toBeUndefined();
			expect(getAccountAccess).not.toHaveBeenCalled();
		});
	});
});

describe("POST /api/user/changePassword (#287, ACC-4)", () => {
	const body = { currentPassword: "old-password", newPassword: "new-password-1", retypePassword: "new-password-1" };

	beforeEach(() => {
		requireUserSession.mockResolvedValue({
			user: { id: 7, username: "sean", email: "sean@example.com", emailVerified: true },
			sessionVersion: 0,
			sessionMaxAge: 31_536_000,
		});
		readBody.mockResolvedValue(body);
	});

	it("changes the password, then keeps this session on the new version with its lifetime", async () => {
		const result = await changePasswordHandler(eventWith());

		expect(result.Success).toBe(true);
		expect(consume).toHaveBeenCalledWith("passwordChange", "7", "203.0.113.9");
		expect(verifyPassword).toHaveBeenCalledWith("stored-hash", "old-password");
		expect(changePassword).toHaveBeenCalledWith(7, "stored-hash", "hash(new-password-1)");
		expect(setUserSession).toHaveBeenCalledWith(expect.anything(), { sessionVersion: 4 }, { maxAge: 31_536_000 });
	});

	it("refuses an API key, which must not be able to replace a sign-in", async () => {
		const result = await changePasswordHandler(eventWith({ Authorization: "leaked-key" }));

		expect(result.Success).toBe(false);
		expect(consume).not.toHaveBeenCalled();
		expect(changePassword).not.toHaveBeenCalled();
	});

	it("refuses a wrong current password after spending an attempt", async () => {
		verifyPassword.mockResolvedValue(false);

		const result = await changePasswordHandler(eventWith());

		expect(result).toMatchObject({ Success: false, Message: "Current password is incorrect" });
		expect(consume).toHaveBeenCalledTimes(1);
		expect(changePassword).not.toHaveBeenCalled();
		expect(setUserSession).not.toHaveBeenCalled();
	});

	it("refuses without checking the password once the limit is spent", async () => {
		consume.mockResolvedValue({ Allowed: false, RetryAfterSeconds: 60 });

		const result = await changePasswordHandler(eventWith());

		expect(result.Success).toBe(false);
		expect(verifyPassword).not.toHaveBeenCalled();
	});

	it.each([
		[{ ...body, newPassword: "short", retypePassword: "short" }, "Password must be at least 8 characters"],
		[{ ...body, newPassword: 12345678, retypePassword: 12345678 }, "Password is required"],
		[{ ...body, retypePassword: "something-else" }, "Passwords do not match"],
		[{ ...body, currentPassword: "" }, "Current password is required"],
	])("refuses %j before spending an attempt", async (posted, message) => {
		readBody.mockResolvedValue(posted);

		const result = await changePasswordHandler(eventWith());

		expect(result).toMatchObject({ Success: false, Message: message });
		expect(consume).not.toHaveBeenCalled();
	});

	it("refuses an account with no password to change", async () => {
		getUserById.mockResolvedValue({ Id: 7, Password: null });

		const result = await changePasswordHandler(eventWith());

		expect(result.Success).toBe(false);
		expect(consume).not.toHaveBeenCalled();
	});

	it("reports a password that changed meanwhile without touching the session", async () => {
		changePassword.mockResolvedValue(null);

		const result = await changePasswordHandler(eventWith());

		expect(result.Success).toBe(false);
		expect(setUserSession).not.toHaveBeenCalled();
	});
});

describe("the password rule on signup and reset (#287, SEC-6)", () => {
	it("refuses a seven-character password at signup", async () => {
		readBody.mockResolvedValue({ username: "a", email: "a@example.com", password: "1234567", retypePassword: "1234567" });

		const result = await signupHandler(eventWith());

		expect(result).toMatchObject({ Success: false, Message: "Password must be at least 8 characters" });
	});

	it("refuses a seven-character password on reset, before touching the token", async () => {
		readBody.mockResolvedValue({ token: "t", password: "1234567", retypePassword: "1234567" });

		const result = await completeResetHandler(eventWith());

		expect(result).toMatchObject({ Success: false, Message: "Password must be at least 8 characters" });
		expect(completePasswordReset).not.toHaveBeenCalled();
	});

	it("refuses a password that is not a string on reset", async () => {
		readBody.mockResolvedValue({ token: "t", password: ["a"], retypePassword: ["a"] });

		const result = await completeResetHandler(eventWith());

		expect(result.Success).toBe(false);
		expect(completePasswordReset).not.toHaveBeenCalled();
	});

	it("passes an eight-character password on to the reset", async () => {
		completePasswordReset.mockResolvedValue({ Success: true, Message: "Password reset successfully" });
		readBody.mockResolvedValue({ token: "t", password: "12345678", retypePassword: "12345678" });

		const result = await completeResetHandler(eventWith());

		expect(result.Success).toBe(true);
		expect(completePasswordReset).toHaveBeenCalledWith("t", "hash(12345678)");
	});
});

describe("POST /api/auth/apple requires a nonce (#287, SEC-4)", () => {
	it.each([undefined, "", 42])("refuses nonce %j without verifying the token", async (nonce) => {
		readBody.mockResolvedValue({ identityToken: "token", nonce, deviceName: "iPhone" });

		const result = await appleHandler(eventWith());

		expect(result).toMatchObject({ Success: false, Message: "nonce is required" });
		expect(verifyIdentityToken).not.toHaveBeenCalled();
		expect(consume).not.toHaveBeenCalled();
	});
});

describe("API keys are minted under the credential's session version (#287)", () => {
	it("mints a key under the version the session was stamped with", async () => {
		requireUserSession.mockResolvedValue({ user: { id: 7 }, sessionVersion: 2 });
		getAccountAccess.mockResolvedValue({ Exists: true, SuspendedUntil: null, SessionVersion: 2 });
		readBody.mockResolvedValue({ name: "laptop", permission: "edit" });
		createApiKey.mockResolvedValue({ Id: 1, Key: "k" });

		expect(await newApiKeyHandler(eventWith())).toMatchObject({ Success: true });
		expect(createApiKey).toHaveBeenCalledWith(7, "laptop", "edit", 2);
	});

	it("ends the session when a reset superseded it while the key was being made", async () => {
		requireUserSession.mockResolvedValue({ user: { id: 7 }, sessionVersion: 0 });
		readBody.mockResolvedValue({ name: "laptop", permission: "edit" });
		createApiKey.mockRejectedValue(new CredentialSupersededError());

		await expect(newApiKeyHandler(eventWith())).rejects.toMatchObject({ statusCode: 401, data: { code: "session_revoked" } });
		expect(clearUserSession).toHaveBeenCalledTimes(1);
	});
});
