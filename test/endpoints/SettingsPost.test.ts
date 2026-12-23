import { beforeEach, describe, expect, it, vi } from "vitest";

// POST /api/user/settings. Hackathon security review S1: a request carrying
// only an `Authorization` API key used to leave with a browser session cookie,
// which then opened the session-only routes (new API keys, provider links)
// that a key is deliberately kept out of. The real `authorizeRequest` runs
// here; only the Nitro auto-imports are stubbed.

const setUserSession = vi.fn();
const requireUserSession = vi.fn();
const readBody = vi.fn();
const verifyPassword = vi.fn();
const consume = vi.fn();

class MockHttpError extends Error {
	statusCode: number;
	constructor(input: { statusCode: number; statusMessage: string }) {
		super(input.statusMessage);
		this.statusCode = input.statusCode;
	}
}

vi.stubGlobal("defineEventHandler", (handler: unknown) => handler);
vi.stubGlobal("setUserSession", setUserSession);
vi.stubGlobal("requireUserSession", requireUserSession);
vi.stubGlobal("readBody", readBody);
vi.stubGlobal("verifyPassword", verifyPassword);
vi.stubGlobal("getClientIp", () => "203.0.113.9");
const isEmailDeliveryConfigured = vi.fn(() => true);
vi.stubGlobal("isEmailDeliveryConfigured", isEmailDeliveryConfigured);
vi.stubGlobal("createError", (input: { statusCode: number; statusMessage: string }) => new MockHttpError(input));

const settingsHandler = (await import("~~/server/api/user/settings.post")).default as unknown as (
	event: unknown,
) => Promise<{ Success: boolean; Message: string; ResponseObject?: unknown }>;

describe("POST /api/user/settings", () => {
	const body = {
		username: "victim",
		email: "victim@example.com",
		timeZoneId: 1,
		entryFillType: "end_time",
		percentage_calculation_type: "weight_per_goal",
	};
	let services: Record<string, unknown>;
	let updateUserSettings: ReturnType<typeof vi.fn>;
	let isEmailChange: ReturnType<typeof vi.fn>;

	const eventWith = (headers: Record<string, string>) => ({
		method: "POST",
		headers: new Headers(headers),
		context: { container: { resolve: (name: string) => services[name] } },
	});

	beforeEach(() => {
		vi.clearAllMocks();
		updateUserSettings = vi.fn().mockResolvedValue({ Success: true, Message: "ok", MarkEmailVerified: true });
		// Stored address victim@example.com: anything else is a change.
		isEmailChange = vi.fn(async (_userId: number, email: unknown) => email !== "victim@example.com");
		consume.mockResolvedValue({ Allowed: true, RetryAfterSeconds: 0 });
		services = {
			apiKeyService: {
				authenticateApiKey: vi.fn().mockResolvedValue({
					id: 7,
					name: "victim",
					email: "victim@example.com",
					emailVerified: true,
					permission: "edit",
					suspendedUntil: null,
				}),
			},
			userService: {
				getAccountAccess: vi.fn().mockResolvedValue({ Exists: true, SuspendedUntil: null, SessionVersion: 0 }),
				getUserById: vi.fn().mockResolvedValue({ Id: 7, Password: "stored-hash" }),
			},
			rateLimitService: { consume },
			settingsService: { updateUserSettings, isEmailChange },
		};
		readBody.mockResolvedValue(body);
	});

	it("never gives a request authorized by an API key a browser session", async () => {
		const result = await settingsHandler(eventWith({ Authorization: "leaked-integration-key" }));

		expect(result.Success).toBe(true);
		expect(requireUserSession).not.toHaveBeenCalled();
		expect(setUserSession).not.toHaveBeenCalled();
		// ...and tells the service the request proved nothing beyond the key.
		expect(updateUserSettings.mock.calls[0]![2]).toEqual({
			VerifiedPasswordHash: null,
			PasswordProvided: false,
			BrowserSignedInAt: null,
		});
	});

	it("refreshes the profile in an existing browser session, keeping its sign-in time", async () => {
		const signedInAt = Date.parse("2026-11-17T06:00:00.000Z");
		requireUserSession.mockResolvedValue({
			user: { id: 7, username: "victim", email: "victim@example.com", emailVerified: true },
			loggedInAt: "2026-11-17T06:00:00.000Z",
			signedInAt,
		});

		await settingsHandler(eventWith({}));

		expect(updateUserSettings.mock.calls[0]![2]).toEqual({
			VerifiedPasswordHash: null,
			PasswordProvided: false,
			BrowserSignedInAt: signedInAt,
		});
		expect(setUserSession).toHaveBeenCalledTimes(1);
		const written = setUserSession.mock.calls[0]![1] as Record<string, unknown>;
		expect(written).toEqual({
			user: { id: 7, username: "victim", email: "victim@example.com", emailVerified: true },
		});
		// A browser-session cookie stays one.
		expect(setUserSession.mock.calls[0]![2]).toBeUndefined();
	});

	// The cookie's lifetime is not session data, so `setUserSession` alone
	// would rewrite a Remember Me or provider sign-in as a cookie that ends
	// with the browser.
	it("keeps the lifetime the session cookie was issued with", async () => {
		requireUserSession.mockResolvedValue({
			user: { id: 7, username: "victim", email: "victim@example.com", emailVerified: true },
			signedInAt: Date.now(),
			sessionMaxAge: 60 * 60 * 24 * 365,
		});

		await settingsHandler(eventWith({}));

		expect(setUserSession.mock.calls[0]![2]).toEqual({ maxAge: 60 * 60 * 24 * 365 });
	});

	it("checks a submitted current password against the stored hash, rate-limited per account", async () => {
		readBody.mockResolvedValue({ ...body, email: "new@example.com", currentPassword: "hunter2" });
		verifyPassword.mockResolvedValue(true);

		await settingsHandler(eventWith({ Authorization: "key" }));

		expect(consume).toHaveBeenCalledWith("emailChangePassword", "7", "203.0.113.9");
		expect(verifyPassword).toHaveBeenCalledWith("stored-hash", "hunter2");
		// The hash it matched, so the save can insist the account still has it.
		expect(updateUserSettings.mock.calls[0]![2]).toEqual({
			VerifiedPasswordHash: "stored-hash",
			PasswordProvided: true,
			BrowserSignedInAt: null,
		});
	});

	it("marks PasswordProvided true without a verified hash when the submitted current password is wrong (ACC-8)", async () => {
		readBody.mockResolvedValue({ ...body, email: "new@example.com", currentPassword: "wrong-password" });
		verifyPassword.mockResolvedValue(false);

		await settingsHandler(eventWith({ Authorization: "key" }));

		expect(consume).toHaveBeenCalledWith("emailChangePassword", "7", "203.0.113.9");
		expect(verifyPassword).toHaveBeenCalledWith("stored-hash", "wrong-password");
		expect(updateUserSettings.mock.calls[0]![2]).toEqual({
			VerifiedPasswordHash: null,
			PasswordProvided: true,
			BrowserSignedInAt: null,
		});
	});

	it("puts what the save stored into the session, not what was posted", async () => {
		requireUserSession.mockResolvedValue({
			user: { id: 7, username: "victim", email: "victim@example.com", emailVerified: true },
			signedInAt: Date.now(),
		});
		readBody.mockResolvedValue({ ...body, username: undefined, email: " victim@example.com " });
		updateUserSettings.mockResolvedValue({
			Success: true,
			Message: "ok",
			MarkEmailVerified: true,
			Username: "victim",
			Email: "victim@example.com",
		});

		await settingsHandler(eventWith({}));

		expect(setUserSession.mock.calls[0]![1]).toEqual({
			user: { id: 7, username: "victim", email: "victim@example.com", emailVerified: true },
		});
	});

	// Earlier releases rewrote `loggedInAt` on every settings save, so it does
	// not say when the session signed in. Only the sign-in handlers write
	// `signedInAt`; a session without it must sign in again.
	it("does not take a legacy loggedInAt as the sign-in time", async () => {
		requireUserSession.mockResolvedValue({
			user: { id: 7, username: "victim", email: "victim@example.com", emailVerified: true },
			loggedInAt: new Date().toISOString(),
		});

		await settingsHandler(eventWith({}));

		expect(updateUserSettings.mock.calls[0]![2]).toEqual({
			VerifiedPasswordHash: null,
			PasswordProvided: false,
			BrowserSignedInAt: null,
		});
	});

	it("spends no password attempt on a save that keeps the email", async () => {
		readBody.mockResolvedValue({ ...body, currentPassword: "hunter2" });
		consume.mockResolvedValue({ Allowed: false, RetryAfterSeconds: 60 });

		const result = await settingsHandler(eventWith({ Authorization: "key" }));

		expect(consume).not.toHaveBeenCalled();
		expect(verifyPassword).not.toHaveBeenCalled();
		expect(result.Success).toBe(true);
	});

	it("spends no password attempt for an account that has no password", async () => {
		readBody.mockResolvedValue({ ...body, email: "new@example.com", currentPassword: "anything" });
		(services.userService as { getUserById: ReturnType<typeof vi.fn> }).getUserById.mockResolvedValue({ Id: 7, Password: null });
		consume.mockResolvedValue({ Allowed: false, RetryAfterSeconds: 60 });

		await settingsHandler(eventWith({ Authorization: "key" }));

		expect(consume).not.toHaveBeenCalled();
		expect(verifyPassword).not.toHaveBeenCalled();
		// The recent sign-in rule decides, in the service.
		expect(updateUserSettings).toHaveBeenCalledTimes(1);
	});

	it("stops checking passwords once the per-account limit is spent", async () => {
		readBody.mockResolvedValue({ ...body, email: "new@example.com", currentPassword: "guess" });
		consume.mockResolvedValue({ Allowed: false, RetryAfterSeconds: 60 });

		const result = await settingsHandler(eventWith({ Authorization: "key" }));

		expect(result.Success).toBe(false);
		expect(verifyPassword).not.toHaveBeenCalled();
		expect(updateUserSettings).not.toHaveBeenCalled();
	});

	// #319: an email change waits for the new address; the endpoint mails it.
	describe("after an email change", () => {
		let sendEmailChangeConfirmation: ReturnType<typeof vi.fn>;
		let discardEmailChange: ReturnType<typeof vi.fn>;
		const pending = {
			OldEmail: "victim@example.com",
			NewEmail: "new@example.com",
			Token: "confirm-token",
			CancelToken: "cancel-token",
			ExpiresAt: 1_800_000_000,
		};

		beforeEach(() => {
			isEmailDeliveryConfigured.mockReturnValue(true);
			sendEmailChangeConfirmation = vi.fn().mockResolvedValue(true);
			discardEmailChange = vi.fn().mockResolvedValue(undefined);
			services.emailService = { sendEmailChangeConfirmation, discardEmailChange };
			updateUserSettings.mockResolvedValue({
				Success: true, Message: "Settings updated", MarkEmailVerified: true, Email: "victim@example.com",
				EmailChanged: false, PendingEmailChange: pending,
			});
			readBody.mockResolvedValue({ ...body, email: "new@example.com", currentPassword: "pw" });
			verifyPassword.mockResolvedValue(true);
		});

		it("holds the change on an instance with email", async () => {
			await settingsHandler(eventWith({ Authorization: "key" }));

			expect(updateUserSettings).toHaveBeenCalledWith(
				expect.anything(), expect.anything(), expect.anything(), { HoldEmailChange: true },
			);
		});

		it("applies the change at once on an instance without email, and mails nothing", async () => {
			isEmailDeliveryConfigured.mockReturnValue(false);
			updateUserSettings.mockResolvedValue({
				Success: true, Message: "Settings updated", MarkEmailVerified: false, Email: "new@example.com", EmailChanged: true,
			});

			const result = await settingsHandler(eventWith({ Authorization: "key" }));

			expect(updateUserSettings).toHaveBeenCalledWith(
				expect.anything(), expect.anything(), expect.anything(), { HoldEmailChange: false },
			);
			expect(result).toMatchObject({ Success: true, ResponseObject: { PendingEmail: null } });
			expect(sendEmailChangeConfirmation).not.toHaveBeenCalled();
		});

		it("mails the confirmation and names the pending address", async () => {
			const result = await settingsHandler(eventWith({ Authorization: "key" }));

			expect(result).toMatchObject({ Success: true, ResponseObject: { PendingEmail: "new@example.com" } });
			expect(consume).toHaveBeenCalledWith("verificationEmail", "7", "203.0.113.9");
			expect(sendEmailChangeConfirmation).toHaveBeenCalledWith(pending);
			expect(discardEmailChange).not.toHaveBeenCalled();
		});

		it("withdraws the change and says so once the email limit is spent", async () => {
			consume.mockImplementation(async (action: string) => ({ Allowed: action !== "verificationEmail", RetryAfterSeconds: 0 }));

			const result = await settingsHandler(eventWith({ Authorization: "key" }));

			expect(result.Success).toBe(false);
			expect(result.Message).toMatch(/too many emails/);
			expect(sendEmailChangeConfirmation).not.toHaveBeenCalled();
			expect(discardEmailChange).toHaveBeenCalledWith("confirm-token");
		});

		it("withdraws the change and says so when the send throws", async () => {
			sendEmailChangeConfirmation.mockRejectedValue(new Error("provider down"));
			vi.spyOn(console, "error").mockImplementation(() => {});

			const result = await settingsHandler(eventWith({ Authorization: "key" }));

			expect(result.Success).toBe(false);
			expect(result.Message).toMatch(/could not be sent, so your email address is unchanged/);
			expect(discardEmailChange).toHaveBeenCalledWith("confirm-token");
		});

		it("sends nothing when the address did not change", async () => {
			updateUserSettings.mockResolvedValue({ Success: true, Message: "ok", MarkEmailVerified: true, EmailChanged: false });
			readBody.mockResolvedValue(body);

			const result = await settingsHandler(eventWith({ Authorization: "key" }));

			expect(result).toMatchObject({ Success: true, ResponseObject: { PendingEmail: null } });
			expect(sendEmailChangeConfirmation).not.toHaveBeenCalled();
		});
	});
});
