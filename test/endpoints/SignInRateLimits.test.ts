import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RateLimitAction } from "~~/app/utils/server/services/interfaces/IRateLimitService";

// Sign-in, password-reset and verification endpoints after #286: the order
// and keys of their rate limits (SEC-13, SEC2-4), the password check that runs
// whether or not the account exists (SEC-8), and the reset email that is not
// awaited (SEC-8). The Nitro auto-imports are stubbed; `verifyAccountPassword`
// is the real one, over stubbed `hashPassword`/`verifyPassword`.

const readBody = vi.fn();
const getQuery = vi.fn<() => Record<string, unknown>>(() => ({}));
const verifyPassword = vi.fn();
const hashPassword = vi.fn(async (value: string) => `$scrypt$dummy-of-${value.length}`);
const replaceUserSession = vi.fn();
const verifyTurnstileIfConfigured = vi.fn();
const isTurnstileConfigured = vi.fn(() => true);

vi.stubGlobal("defineEventHandler", (handler: unknown) => handler);
vi.stubGlobal("readBody", readBody);
vi.stubGlobal("getQuery", getQuery);
vi.stubGlobal("verifyPassword", verifyPassword);
vi.stubGlobal("hashPassword", hashPassword);
vi.stubGlobal("replaceUserSession", replaceUserSession);
vi.stubGlobal("getClientIp", () => "203.0.113.9");
vi.stubGlobal("isEmailDeliveryConfigured", () => true);
vi.stubGlobal("isTurnstileConfigured", isTurnstileConfigured);
vi.stubGlobal("verifyTurnstileIfConfigured", verifyTurnstileIfConfigured);
vi.stubGlobal("verifyAccountPassword", (await import("~~/server/utils/accountPassword")).verifyAccountPassword);

type Handler = (event: unknown) => Promise<{ Success: boolean; Message: string; ResponseObject: unknown }>;
const login = (await import("~~/server/api/auth/login.post")).default as unknown as Handler;
const token = (await import("~~/server/api/auth/token.post")).default as unknown as Handler;
const forgotPassword = (await import("~~/server/api/email/forgotPassword.post")).default as unknown as Handler;
const completeVerification = (await import("~~/server/api/email/completeVerification.get")).default as unknown as Handler;

const calls: string[] = [];
let refuse: RateLimitAction | null = null;
const consume = vi.fn(async (action: RateLimitAction, _key: string, _sourceIp?: string) => {
	calls.push(`consume:${action}`);
	return action === refuse ? { Allowed: false, RetryAfterSeconds: 60 } : { Allowed: true, RetryAfterSeconds: 0 };
});
const getUserByEmail = vi.fn();
const sendPasswordResetEmail = vi.fn();
const completeVerificationService = vi.fn();
const createApiKey = vi.fn();

const services: Record<string, unknown> = {
	rateLimitService: { consume },
	userService: { getUserByEmail },
	passwordResetService: { sendPasswordResetEmail },
	emailService: { completeVerification: completeVerificationService },
	apiKeyService: { createApiKey },
};
const event = () => ({ context: { container: { resolve: (name: string) => services[name] } } });

const account = { Id: 7, Username: "owner", Email: "owner@example.com", EmailVerified: true, Password: "$scrypt$real" };

beforeEach(() => {
	calls.length = 0;
	refuse = null;
	vi.clearAllMocks();
	verifyTurnstileIfConfigured.mockImplementation(async () => {
		calls.push("turnstile");
		return true;
	});
});

describe.each([
	["login", () => login, "login"],
	["token", () => token, "deviceToken"],
] as const)("POST /api/auth/%s", (_name, handler, prefix) => {
	const body = { email: " Owner@Example.com ", password: "guess", deviceName: "Phone" };

	// SEC-13: the tight limit counts the email per address, the backstop per email.
	it("consumes the per-address email limit before the per-email backstop, keyed by the address", async () => {
		readBody.mockResolvedValue(body);
		getUserByEmail.mockResolvedValue(null);

		await handler()(event());

		expect(consume.mock.calls.map((call) => call[0])).toEqual([`${prefix}Ip`, `${prefix}EmailIp`, `${prefix}Email`]);
		expect(consume).toHaveBeenCalledWith(`${prefix}EmailIp`, "owner@example.com", "203.0.113.9");
		expect(consume).toHaveBeenCalledWith(`${prefix}Email`, "owner@example.com", "203.0.113.9");
	});

	it("stops at the per-address email limit without spending the backstop", async () => {
		readBody.mockResolvedValue(body);
		refuse = `${prefix}EmailIp`;

		const result = await handler()(event());

		expect(result).toMatchObject({ Success: false, Message: `Rate limit exceeded (${prefix}EmailIp)` });
		expect(consume).not.toHaveBeenCalledWith(`${prefix}Email`, expect.anything(), expect.anything());
		expect(getUserByEmail).not.toHaveBeenCalled();
	});

	// SEC-8: an unknown address and a password-less account spend the same
	// scrypt check as a wrong password.
	it.each([
		["an unknown address", null],
		["an account with no password", { ...account, Password: null }],
	])("runs a password check for %s and answers as for a wrong password", async (_label, user) => {
		readBody.mockResolvedValue(body);
		getUserByEmail.mockResolvedValue(user);
		verifyPassword.mockResolvedValue(true);

		const result = await handler()(event());

		expect(result).toMatchObject({ Success: false, Message: "Invalid credentials" });
		expect(verifyPassword).toHaveBeenCalledTimes(1);
		expect(verifyPassword).toHaveBeenCalledWith(expect.stringMatching(/^\$scrypt\$dummy/), "guess");
		expect(replaceUserSession).not.toHaveBeenCalled();
		expect(createApiKey).not.toHaveBeenCalled();
	});

	it("answers a wrong password the same way", async () => {
		readBody.mockResolvedValue(body);
		getUserByEmail.mockResolvedValue(account);
		verifyPassword.mockResolvedValue(false);

		expect(await handler()(event())).toMatchObject({ Success: false, Message: "Invalid credentials" });
		expect(verifyPassword).toHaveBeenCalledWith("$scrypt$real", "guess");
	});

	it("signs in with the right password", async () => {
		readBody.mockResolvedValue(body);
		getUserByEmail.mockResolvedValue(account);
		verifyPassword.mockResolvedValue(true);
		createApiKey.mockResolvedValue({ Key: "k" });

		expect(await handler()(event())).toMatchObject({ Success: true });
	});
});

describe("POST /api/email/forgotPassword", () => {
	// SEC2-4: a flood must not become outbound requests to Cloudflare.
	it("spends the IP limit before the Turnstile round trip", async () => {
		readBody.mockResolvedValue({ email: "owner@example.com", turnstileToken: "t" });
		sendPasswordResetEmail.mockResolvedValue(true);

		await forgotPassword(event());

		expect(calls).toEqual(["consume:forgotPasswordIp", "turnstile", "consume:forgotPasswordEmailIp", "consume:forgotPasswordEmail"]);
	});

	it("does not call Turnstile once the IP limit is spent", async () => {
		readBody.mockResolvedValue({ email: "owner@example.com", turnstileToken: "t" });
		refuse = "forgotPasswordIp";

		expect(await forgotPassword(event())).toMatchObject({ Success: false, Message: "Rate limit exceeded (forgotPasswordIp)" });
		expect(verifyTurnstileIfConfigured).not.toHaveBeenCalled();
	});

	it("stops at the per-address email limit without spending the backstop", async () => {
		readBody.mockResolvedValue({ email: "owner@example.com", turnstileToken: "t" });
		refuse = "forgotPasswordEmailIp";

		expect(await forgotPassword(event())).toMatchObject({ Success: false, Message: "Rate limit exceeded (forgotPasswordEmailIp)" });
		expect(calls).not.toContain("consume:forgotPasswordEmail");
		expect(sendPasswordResetEmail).not.toHaveBeenCalled();
	});

	// SEC-8: the provider round trip happens only for a real, verified account.
	it("answers without waiting for the reset email to go out", async () => {
		readBody.mockResolvedValue({ email: "owner@example.com", turnstileToken: "t" });
		sendPasswordResetEmail.mockReturnValue(new Promise(() => {}));

		expect(await forgotPassword(event())).toMatchObject({ Success: true });
		expect(sendPasswordResetEmail).toHaveBeenCalledWith("owner@example.com");
	});

	it("logs a failed send instead of leaving the rejection unhandled", async () => {
		const log = vi.spyOn(console, "error").mockImplementation(() => {});
		readBody.mockResolvedValue({ email: "owner@example.com", turnstileToken: "t" });
		sendPasswordResetEmail.mockRejectedValue(new Error("provider down"));

		expect(await forgotPassword(event())).toMatchObject({ Success: true });
		await vi.waitFor(() => expect(log).toHaveBeenCalled());
		log.mockRestore();
	});
});

describe("GET /api/email/completeVerification", () => {
	// SEC2-4: each request is an unauthenticated token lookup.
	it("refuses once the IP limit is spent, before looking the token up", async () => {
		getQuery.mockReturnValue({ token: "abc" });
		refuse = "completeVerificationIp";

		const result = await completeVerification(event());

		expect(result.Success).toBe(false);
		expect(result.Message).toContain("Rate limit exceeded (completeVerificationIp)");
		expect(consume).toHaveBeenCalledWith("completeVerificationIp", "203.0.113.9");
		expect(completeVerificationService).not.toHaveBeenCalled();
	});

	it("verifies under the limit", async () => {
		getQuery.mockReturnValue({ token: "abc" });
		completeVerificationService.mockResolvedValue({ Success: true, Message: "Email verified" });

		expect(await completeVerification(event())).toMatchObject({ Success: true, Message: "Email verified" });
		expect(completeVerificationService).toHaveBeenCalledWith("abc");
	});
});
