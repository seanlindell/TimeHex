import { beforeEach, describe, expect, it, vi } from "vitest";
import { AccountBillingUnconfirmedError, AccountStillSubscribedError } from "~~/app/utils/server/services/interfaces/IUserService";

// POST /api/user/deleteAccount (#283: SEC-1, DAT-5) and what the rest of the
// app does with a session whose account has been deleted (DAT-13, USE2-5).
// The real `authorizeRequest` runs; only the Nitro auto-imports are stubbed.

const requireUserSession = vi.fn();
const clearUserSession = vi.fn();
const verifyPassword = vi.fn();
const readBody = vi.fn();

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
vi.stubGlobal("requireUserSession", requireUserSession);
vi.stubGlobal("clearUserSession", clearUserSession);
vi.stubGlobal("verifyPassword", verifyPassword);
vi.stubGlobal("readBody", readBody);
vi.stubGlobal("getClientIp", () => "203.0.113.9");
vi.stubGlobal("createError", (input: { statusCode: number; statusMessage: string; data?: unknown }) => new MockHttpError(input));

type Result = { Success: boolean; Message: string; ResponseObject: unknown };
const deleteAccountHandler = (await import("~~/server/api/user/deleteAccount.post")).default as unknown as (
	event: unknown,
) => Promise<Result>;
const { authorizeRequestDetailed } = await import("~~/app/utils/authorizeRequest");

const allow = { Allowed: true, RetryAfterSeconds: 0 };
const refuse = { Allowed: false, RetryAfterSeconds: 120 };

function setup(account: { Password: string | null }) {
	const services = {
		userService: {
			getAccountAccess: vi.fn().mockResolvedValue({ Exists: true, SuspendedUntil: null, SessionVersion: 0 }),
			getUserById: vi.fn().mockResolvedValue({ Id: 7, ...account }),
			deleteAccount: vi.fn().mockResolvedValue({ AppleAccessRemains: false }),
		},
		emailService: {
			verifyAccountDeletionToken: vi.fn().mockResolvedValue({ Success: true, Message: "Token valid" }),
		},
		rateLimitService: { consume: vi.fn().mockResolvedValue(allow) },
	};
	const event = {
		method: "POST",
		headers: new Headers(),
		context: { container: { resolve: (name: string) => services[name as keyof typeof services] } },
	};
	return { services, event };
}

beforeEach(() => {
	vi.clearAllMocks();
	requireUserSession.mockResolvedValue({ user: { id: 7, username: "sean", email: "s@example.com", emailVerified: true } });
});

describe("POST /api/user/deleteAccount limits the proof it checks (SEC-1)", () => {
	it("spends an attempt on the account before checking the password", async () => {
		const { services, event } = setup({ Password: "stored-hash" });
		readBody.mockResolvedValue({ password: "guess" });
		verifyPassword.mockResolvedValue(false);

		const result = await deleteAccountHandler(event);

		expect(result).toMatchObject({ Success: false, Message: "Invalid password" });
		expect(services.rateLimitService.consume).toHaveBeenCalledWith("accountDeletionProof", "7", "203.0.113.9");
		expect(services.userService.deleteAccount).not.toHaveBeenCalled();
	});

	it("refuses without checking the password once the limit is spent", async () => {
		const { services, event } = setup({ Password: "stored-hash" });
		readBody.mockResolvedValue({ password: "right" });
		services.rateLimitService.consume.mockResolvedValue(refuse);

		const result = await deleteAccountHandler(event);

		expect(result).toMatchObject({ Success: false, Message: "Too many attempts" });
		expect(verifyPassword).not.toHaveBeenCalled();
		expect(services.userService.deleteAccount).not.toHaveBeenCalled();
	});

	it("refuses without checking the emailed code once the limit is spent", async () => {
		const { services, event } = setup({ Password: null });
		readBody.mockResolvedValue({ token: "code-123" });
		services.rateLimitService.consume.mockResolvedValue(refuse);

		const result = await deleteAccountHandler(event);

		expect(result.Success).toBe(false);
		expect(services.emailService.verifyAccountDeletionToken).not.toHaveBeenCalled();
		expect(services.userService.deleteAccount).not.toHaveBeenCalled();
	});

	it("deletes the account and ends the session on the right password", async () => {
		const { services, event } = setup({ Password: "stored-hash" });
		readBody.mockResolvedValue({ password: "right" });
		verifyPassword.mockResolvedValue(true);

		const result = await deleteAccountHandler(event);

		expect(result).toMatchObject({ Success: true, ResponseObject: null });
		expect(services.userService.deleteAccount).toHaveBeenCalledWith(7, undefined);
		expect(clearUserSession).toHaveBeenCalled();
	});

	it("still succeeds when Apple's access could not be revoked, and says what to do about it", async () => {
		const { services, event } = setup({ Password: "stored-hash" });
		services.userService.deleteAccount.mockResolvedValue({ AppleAccessRemains: true });
		readBody.mockResolvedValue({ password: "right" });
		verifyPassword.mockResolvedValue(true);

		const result = await deleteAccountHandler(event);

		expect(result).toMatchObject({ Success: true, ResponseObject: expect.stringContaining("account.apple.com") });
		expect(clearUserSession).toHaveBeenCalled();
	});
});

describe("POST /api/user/deleteAccount and the hosted plan (#133)", () => {
	for (const { error, message, text } of [
		{ error: new AccountStillSubscribedError(), message: "Account still subscribed", text: /Cancel it first/ },
		{ error: new AccountBillingUnconfirmedError(), message: "Billing state unconfirmed", text: /nothing was deleted/ },
	]) {
		it(`explains a ${error.name} and keeps the session`, async () => {
			const { services, event } = setup({ Password: "stored-hash" });
			readBody.mockResolvedValue({ password: "right" });
			verifyPassword.mockResolvedValue(true);
			services.userService.deleteAccount.mockRejectedValue(error);

			const result = await deleteAccountHandler(event);

			expect(result).toMatchObject({ Success: false, Message: message, ResponseObject: expect.stringMatching(text) });
			expect(clearUserSession).not.toHaveBeenCalled();
		});
	}
});

describe("POST /api/user/deleteAccount refuses a proof that is not a string (DAT-5)", () => {
	for (const password of [123, { $ne: "" }, ["a"], true, null, ""]) {
		it(`answers a password of ${JSON.stringify(password)} without a 500 or an attempt`, async () => {
			const { services, event } = setup({ Password: "stored-hash" });
			readBody.mockResolvedValue({ password });

			const result = await deleteAccountHandler(event);

			expect(result).toMatchObject({ Success: false, Message: "Password is required" });
			expect(verifyPassword).not.toHaveBeenCalled();
			expect(services.rateLimitService.consume).not.toHaveBeenCalled();
		});
	}

	for (const token of [123, { a: 1 }, ["code"], "   "]) {
		it(`answers a token of ${JSON.stringify(token)} without a 500 or an attempt`, async () => {
			const { services, event } = setup({ Password: null });
			readBody.mockResolvedValue({ token });

			const result = await deleteAccountHandler(event);

			expect(result.Success).toBe(false);
			expect(services.emailService.verifyAccountDeletionToken).not.toHaveBeenCalled();
			expect(services.rateLimitService.consume).not.toHaveBeenCalled();
		});
	}

	it("answers an empty body", async () => {
		const { event } = setup({ Password: "stored-hash" });
		readBody.mockResolvedValue(undefined);

		expect(await deleteAccountHandler(event)).toMatchObject({ Success: false, Message: "Password is required" });
	});
});

describe("a session whose account was deleted (DAT-13, USE2-5)", () => {
	for (const method of ["GET", "POST"]) {
		it(`is refused with a 401 on a ${method} and its cookie is cleared`, async () => {
			const { services, event } = setup({ Password: null });
			services.userService.getAccountAccess.mockResolvedValue({ Exists: false });

			const error = await authorizeRequestDetailed({ ...event, method } as never).catch((err: unknown) => err);

			expect(error).toBeInstanceOf(MockHttpError);
			expect(error).toMatchObject({ statusCode: 401, data: { code: "account_deleted" } });
			expect(clearUserSession).toHaveBeenCalledTimes(1);
		});
	}

	it("still lets a live account's session through", async () => {
		const { event } = setup({ Password: null });

		const result = await authorizeRequestDetailed(event as never);

		expect(result).toMatchObject({ via: "session", user: { id: 7 } });
		expect(clearUserSession).not.toHaveBeenCalled();
	});
});
