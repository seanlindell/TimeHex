import { beforeEach, describe, expect, it, vi } from "vitest";
import { UserIdentityConflictError } from "~~/app/utils/server/repositories/interfaces/IUserRepository";

// Endpoint contract tests for issue #284 (SEC-7, USE-5, DAT-11):
// - Email normalization (trim + case-fold) on write and lookup across signup,
//   login, device-token login, and forgot-password.
// - Consistent email format validation across signup and forgot-password.
// - Concurrent signup conflict (`UserIdentityConflictError`) returns a clean
//   ActionResult refusal instead of an unhandled 500.

const readBody = vi.fn();
const hashPassword = vi.fn();
const verifyPassword = vi.fn();
const replaceUserSession = vi.fn();
const areSignupsOpen = vi.fn();
const verifyTurnstileIfConfigured = vi.fn();
const isTurnstileConfigured = vi.fn();
const isEmailDeliveryConfigured = vi.fn();
const signupsEnabledByConfig = vi.fn();

vi.stubGlobal("defineEventHandler", (handler: unknown) => handler);
vi.stubGlobal("readBody", readBody);
vi.stubGlobal("hashPassword", hashPassword);
vi.stubGlobal("verifyPassword", verifyPassword);
vi.stubGlobal("replaceUserSession", replaceUserSession);
vi.stubGlobal("getClientIp", () => "203.0.113.9");
vi.stubGlobal("areSignupsOpen", areSignupsOpen);
vi.stubGlobal("verifyTurnstileIfConfigured", verifyTurnstileIfConfigured);
vi.stubGlobal("isTurnstileConfigured", isTurnstileConfigured);
vi.stubGlobal("isEmailDeliveryConfigured", isEmailDeliveryConfigured);
vi.stubGlobal("signupsEnabledByConfig", signupsEnabledByConfig);
vi.stubGlobal("verifyAccountPassword", (await import("~~/server/utils/accountPassword")).verifyAccountPassword);

type Result = { Success: boolean; Message: string; ResponseObject: unknown };
type Handler = (event: unknown) => Promise<Result>;

const signupHandler = (await import("~~/server/api/auth/signup.post")).default as unknown as Handler;
const loginHandler = (await import("~~/server/api/auth/login.post")).default as unknown as Handler;
const tokenHandler = (await import("~~/server/api/auth/token.post")).default as unknown as Handler;
const forgotPasswordHandler = (await import("~~/server/api/email/forgotPassword.post")).default as unknown as Handler;

describe("email normalization, validation, and signup race endpoints (#284)", () => {
	let services: Record<string, unknown>;
	let consume: ReturnType<typeof vi.fn>;
	let getUserByEmail: ReturnType<typeof vi.fn>;
	let createUser: ReturnType<typeof vi.fn>;
	let sendVerificationEmail: ReturnType<typeof vi.fn>;
	let sendPasswordResetEmail: ReturnType<typeof vi.fn>;
	let createApiKey: ReturnType<typeof vi.fn>;

	const makeEvent = () => ({
		method: "POST",
		headers: new Headers(),
		context: { container: { resolve: (name: string) => services[name] } },
	});

	beforeEach(() => {
		vi.clearAllMocks();
		areSignupsOpen.mockResolvedValue(true);
		verifyTurnstileIfConfigured.mockResolvedValue(true);
		isTurnstileConfigured.mockReturnValue(false);
		isEmailDeliveryConfigured.mockReturnValue(true);
		signupsEnabledByConfig.mockReturnValue(true);
		hashPassword.mockResolvedValue("hashed-password");
		verifyPassword.mockResolvedValue(true);

		consume = vi.fn().mockResolvedValue({ Allowed: true, RetryAfterSeconds: 0 });
		getUserByEmail = vi.fn().mockResolvedValue(null);
		createUser = vi.fn().mockResolvedValue(42);
		sendVerificationEmail = vi.fn().mockResolvedValue(true);
		sendPasswordResetEmail = vi.fn().mockResolvedValue(true);
		createApiKey = vi.fn().mockResolvedValue({ Id: 1, Name: "iPhone", Key: "secret-key", Permission: "edit" });

		services = {
			rateLimitService: { consume },
			userService: { getUserByEmail, createUser },
			emailService: { sendVerificationEmail },
			passwordResetService: { sendPasswordResetEmail },
			apiKeyService: { createApiKey },
		};
	});

	describe("POST /api/auth/signup", () => {
		const validBody = {
			username: "Alice",
			email: "  Alice@Example.COM  ",
			password: "password123",
			retypePassword: "password123",
			timezone: "America/New_York",
		};

		it("normalizes email before duplicate check, user creation, verification mail, and session", async () => {
			readBody.mockResolvedValue(validBody);

			const result = await signupHandler(makeEvent());

			expect(result).toEqual({ Success: true, Message: "Signup successful", ResponseObject: null });
			expect(getUserByEmail).toHaveBeenCalledWith("alice@example.com");
			expect(createUser).toHaveBeenCalledWith(
				expect.objectContaining({ email: "alice@example.com" }),
				true,
			);
			expect(sendVerificationEmail).toHaveBeenCalledWith(42, "alice@example.com");
			expect(replaceUserSession).toHaveBeenCalledWith(
				expect.anything(),
				expect.objectContaining({
					user: expect.objectContaining({ id: 42, email: "alice@example.com" }),
				}),
			);
		});

		it("returns a controlled refusal instead of 500 on concurrent UserIdentityConflictError (DAT-11)", async () => {
			readBody.mockResolvedValue(validBody);
			createUser.mockRejectedValue(new UserIdentityConflictError());

			const result = await signupHandler(makeEvent());

			expect(result).toEqual({ Success: false, Message: "Email already in use", ResponseObject: null });
			expect(sendVerificationEmail).not.toHaveBeenCalled();
			expect(replaceUserSession).not.toHaveBeenCalled();
		});

		it.each([
			["whitespace only", "   ", "Email is required"],
			["missing domain", "not-an-email", "Enter a valid email address"],
			["missing TLD", "alice@localhost", "Enter a valid email address"],
			["non-string array (SEC-7)", ["alice@example.com"], "Enter a valid email address"],
			["non-string object (SEC-7)", { to: "alice@example.com" }, "Enter a valid email address"],
			["over 254 characters", `${"a".repeat(64)}@${"b".repeat(62)}.${"c".repeat(62)}.${"d".repeat(62)}.com`, "Email must be 254 characters or fewer"],
		])("refuses invalid signup email (%s) without hashing or touching the database", async (_label, email, message) => {
			readBody.mockResolvedValue({ ...validBody, email });

			const result = await signupHandler(makeEvent());

			expect(result).toEqual({ Success: false, Message: message, ResponseObject: null });
			expect(hashPassword).not.toHaveBeenCalled();
			expect(getUserByEmail).not.toHaveBeenCalled();
			expect(createUser).not.toHaveBeenCalled();
			expect(sendVerificationEmail).not.toHaveBeenCalled();
		});
	});

	describe("POST /api/auth/login and POST /api/auth/token", () => {
		it("normalizes email identically for rate limiting and user lookup on login", async () => {
			readBody.mockResolvedValue({ email: "  Alice@Example.COM  ", password: "password123" });
			getUserByEmail.mockResolvedValue({
				Id: 7,
				Username: "Alice",
				Email: "alice@example.com",
				EmailVerified: true,
				Password: "hashed-password",
			});

			const result = await loginHandler(makeEvent());

			expect(result.Success).toBe(true);
			expect(consume).toHaveBeenCalledWith("loginEmailIp", "alice@example.com", "203.0.113.9");
			expect(consume).toHaveBeenCalledWith("loginEmail", "alice@example.com", "203.0.113.9");
			expect(getUserByEmail).toHaveBeenCalledWith("alice@example.com");
		});

		it("normalizes email identically for rate limiting and user lookup on device-token login", async () => {
			readBody.mockResolvedValue({ email: "  Alice@Example.COM  ", password: "password123", deviceName: "iPhone" });
			getUserByEmail.mockResolvedValue({
				Id: 7,
				Username: "Alice",
				Email: "alice@example.com",
				EmailVerified: true,
				Password: "hashed-password",
			});

			const result = await tokenHandler(makeEvent());

			expect(result.Success).toBe(true);
			expect(consume).toHaveBeenCalledWith("deviceTokenEmailIp", "alice@example.com", "203.0.113.9");
			expect(consume).toHaveBeenCalledWith("deviceTokenEmail", "alice@example.com", "203.0.113.9");
			expect(getUserByEmail).toHaveBeenCalledWith("alice@example.com");
		});

		it.each([["   "], [["a@b.com"]], [{ email: "a@b.com" }]])(
			"refuses blank or non-string email %j on login and token endpoints",
			async (badEmail) => {
				readBody.mockResolvedValue({ email: badEmail, password: "password123", deviceName: "iPhone" });

				expect((await loginHandler(makeEvent())).Success).toBe(false);
				expect((await tokenHandler(makeEvent())).Success).toBe(false);
				expect(getUserByEmail).not.toHaveBeenCalled();
			},
		);
	});

	describe("POST /api/email/forgotPassword", () => {
		it("normalizes email before both rate limiting and PasswordResetService lookup (DAT-11)", async () => {
			readBody.mockResolvedValue({ email: "  Alice@Example.COM  " });

			const result = await forgotPasswordHandler(makeEvent());

			expect(result.Success).toBe(true);
			expect(consume).toHaveBeenCalledWith("forgotPasswordEmailIp", "alice@example.com", "203.0.113.9");
			expect(consume).toHaveBeenCalledWith("forgotPasswordEmail", "alice@example.com", "203.0.113.9");
			expect(sendPasswordResetEmail).toHaveBeenCalledWith("alice@example.com");
		});

		it.each([
			["blank", "   ", "Email is required", "Please enter your email address."],
			["malformed", "not-an-email", "Enter a valid email address", "Enter a valid email address."],
			["non-string array", ["alice@example.com"], "Enter a valid email address", "Enter a valid email address."],
			["over 254 characters", `${"a".repeat(64)}@${"b".repeat(62)}.${"c".repeat(62)}.${"d".repeat(62)}.com`, "Email must be 254 characters or fewer", "Email must be 254 characters or fewer."],
		])("validates email format (%s) before rate limiting or reset lookup", async (_label, email, message, copy) => {
			readBody.mockResolvedValue({ email });

			const result = await forgotPasswordHandler(makeEvent());

			expect(result).toEqual({ Success: false, Message: message, ResponseObject: copy });
			expect(consume).not.toHaveBeenCalled();
			expect(sendPasswordResetEmail).not.toHaveBeenCalled();
		});
	});
});
