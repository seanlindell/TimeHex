import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { EmailService } from "~~/app/utils/server/services/EmailService";
import { mockEmailVerificationTokenRepository, mockAccountDeletionTokenRepository, mockUserRepository, mockTransactionManager } from "../helpers/mocks";
import type { IEmailVerificationTokenRepository } from "~~/app/utils/server/repositories/interfaces/IEmailVerificationTokenRepository";
import type { IAccountDeletionTokenRepository } from "~~/app/utils/server/repositories/interfaces/IAccountDeletionTokenRepository";
import type { IUserRepository } from "~~/app/utils/server/repositories/interfaces/IUserRepository";
import type { ITransactionManager } from "~~/app/utils/server/interfaces/ITransactionManager";
import type { AccountDeletionToken } from "~~/shared/types/repository/AccountDeletionToken";
import type { EmailVerificationToken } from "~~/shared/types/repository/EmailVerificationToken";
import type { User as RepositoryUser } from "~~/shared/types/repository/User";

const { sendMock } = vi.hoisted(() => ({ sendMock: vi.fn() }));

vi.mock("resend", () => ({
	Resend: class {
		emails = { send: sendMock };
	},
}));

describe("EmailService", () => {
	let tokenRepository: IEmailVerificationTokenRepository;
	let accountDeletionTokenRepository: IAccountDeletionTokenRepository;
	let userRepository: IUserRepository;
	let transactionManager: ITransactionManager;
	let service: EmailService;

	const NOW_MS = Date.parse("2026-06-13T12:00:00.000Z");
	const NOW_S = Math.floor(NOW_MS / 1000);

	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date(NOW_MS));
		vi.stubEnv("RESEND_API_KEY", "re_test_key");
		vi.spyOn(crypto, "randomUUID").mockReturnValue("fixed-token-0000-0000-0000-000000000000");
		vi.spyOn(console, "log").mockImplementation(() => {});
		vi.spyOn(console, "warn").mockImplementation(() => {});
		sendMock.mockReset();
		sendMock.mockResolvedValue({ error: null });
		tokenRepository = mockEmailVerificationTokenRepository();
		accountDeletionTokenRepository = mockAccountDeletionTokenRepository();
		userRepository = mockUserRepository();
		transactionManager = mockTransactionManager();
		service = new EmailService({
			emailVerificationTokenRepository: tokenRepository,
			accountDeletionTokenRepository,
			userRepository,
			transactionManager,
		});
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllEnvs();
		vi.restoreAllMocks();
	});

	const repoUser = (overrides: Partial<RepositoryUser> = {}): RepositoryUser => ({
		id: 7,
		username: "sean",
		email: "sean@example.com",
		email_verified: true,
		password: "hashed",
		google_id: null,
		...overrides,
	});

	const tokenRecord = (overrides: Partial<EmailVerificationToken> = {}): EmailVerificationToken => ({
		id: 1,
		user_id: 7,
		sent_to: "sean@example.com",
		token: "fixed-token-0000-0000-0000-000000000000",
		expires_at: NOW_S + 3600,
		...overrides,
	});

	describe("sendVerificationEmail", () => {
		it("creates an inactive 6-hour token, sends the email, activates it, and returns true", async () => {
			vi.mocked(userRepository.getUserById).mockResolvedValue(repoUser());

			const result = await service.sendVerificationEmail(7, "sean@example.com");

			expect(result).toBe(true);
			expect(userRepository.lockUserAuthTokens).toHaveBeenCalledWith(7);
			expect(tokenRepository.createToken).toHaveBeenCalledTimes(1);
			expect(tokenRepository.createToken).toHaveBeenCalledWith({
				user_id: 7,
				sent_to: "sean@example.com",
				token: "fixed-token-0000-0000-0000-000000000000",
				expires_at: NOW_S + 60 * 60 * 6,
				active: false,
			});
			expect(sendMock).toHaveBeenCalledTimes(1);
			expect(tokenRepository.activateByToken).toHaveBeenCalledWith("fixed-token-0000-0000-0000-000000000000");
		});

		it("refuses without inserting or mailing when the account email changed before locking", async () => {
			vi.mocked(userRepository.getUserById).mockResolvedValue(repoUser({ email: "moved@example.com" }));

			expect(await service.sendVerificationEmail(7, "sean@example.com")).toBe(false);
			expect(userRepository.lockUserAuthTokens).toHaveBeenCalledWith(7);
			expect(tokenRepository.createToken).not.toHaveBeenCalled();
			expect(sendMock).not.toHaveBeenCalled();
		});

		it("matches case-insensitively and sends to the normalized address", async () => {
			vi.mocked(userRepository.getUserById).mockResolvedValue(repoUser({ email: " Sean@Example.com " }));

			expect(await service.sendVerificationEmail(7, "sean@example.com")).toBe(true);
			expect(tokenRepository.createToken).toHaveBeenCalledWith(expect.objectContaining({
				sent_to: "sean@example.com",
			}));
			expect(sendMock).toHaveBeenCalledWith(expect.objectContaining({
				to: ["sean@example.com"],
			}));
		});

		it("returns false and keeps recipient details out of provider error logs", async () => {
			vi.mocked(userRepository.getUserById).mockResolvedValue(repoUser());
			const log = vi.spyOn(console, "error").mockImplementation(() => {});
			sendMock.mockResolvedValue({
				error: { name: "validation_error", statusCode: 422, message: "Delivery to sean@example.com failed" },
			});

			expect(await service.sendVerificationEmail(7, "sean@example.com")).toBe(false);
			expect(console.log).not.toHaveBeenCalled();
			expect(log.mock.calls).toEqual([[{
				name: "Error",
				message: "Could not send verification email",
				code: 422,
				requestId: null,
			}]]);
			// DAT-16: a link the user never received is never activated and is cleaned up.
			expect(tokenRepository.activateByToken).not.toHaveBeenCalled();
			expect(tokenRepository.deleteByToken).toHaveBeenCalledWith("fixed-token-0000-0000-0000-000000000000");
		});

		it("removes the token and reports failure when the send request throws", async () => {
			vi.spyOn(console, "error").mockImplementation(() => {});
			vi.mocked(userRepository.getUserById).mockResolvedValue(repoUser());
			sendMock.mockRejectedValue(new Error("network down"));

			expect(await service.sendVerificationEmail(7, "sean@example.com")).toBe(false);
			expect(tokenRepository.activateByToken).not.toHaveBeenCalled();
			expect(tokenRepository.deleteByToken).toHaveBeenCalledWith("fixed-token-0000-0000-0000-000000000000");
		});

		it("reports failure without writing a token when no API key is configured", async () => {
			vi.stubEnv("RESEND_API_KEY", "");

			expect(await service.sendVerificationEmail(7, "sean@example.com")).toBe(false);
			expect(tokenRepository.createToken).not.toHaveBeenCalled();
			expect(sendMock).not.toHaveBeenCalled();
		});
	});

	describe("completeVerification", () => {
		it("fails when no token is provided", async () => {
			const result = await service.completeVerification(null);

			expect(result).toEqual({ Success: false, Message: "Token not provided" });
			expect(tokenRepository.getTokenByToken).not.toHaveBeenCalled();
		});

		it("fails when the token is not found", async () => {
			vi.mocked(tokenRepository.getTokenByToken).mockResolvedValue(null);

			const result = await service.completeVerification("abc");

			expect(result.Success).toBe(false);
			expect(userRepository.verifyEmailIfCurrent).not.toHaveBeenCalled();
		});

		// D18: the address check and the write are one conditional UPDATE, so
		// an email change that lands after the token is read cannot be verified
		// by a link sent to the old address.
		it("fails, using up the token, when the account email no longer matches the address the token was sent to", async () => {
			vi.mocked(tokenRepository.getTokenByToken).mockResolvedValue(tokenRecord({ sent_to: "old@example.com" }));
			vi.mocked(tokenRepository.consumeToken).mockResolvedValue(true);
			vi.mocked(userRepository.verifyEmailIfCurrent).mockResolvedValue(false);

			const result = await service.completeVerification("abc");

			expect(result).toEqual({
				Success: false,
				Message: "This account's email does not match the email the verification token was sent to",
			});
			expect(userRepository.verifyEmailIfCurrent).toHaveBeenCalledWith(7, "old@example.com");
			expect(tokenRepository.deleteExpiredOrById).not.toHaveBeenCalled();
		});

		it("reports a committed verification as done even when the expired-link cleanup fails", async () => {
			vi.mocked(tokenRepository.getTokenByToken).mockResolvedValue(tokenRecord());
			vi.mocked(tokenRepository.consumeToken).mockResolvedValue(true);
			vi.mocked(userRepository.verifyEmailIfCurrent).mockResolvedValue(true);
			vi.mocked(tokenRepository.deleteExpiredOrById).mockRejectedValue(new Error("statement timeout"));
			vi.spyOn(console, "error").mockImplementation(() => {});

			expect(await service.completeVerification("abc")).toEqual({ Success: true, Message: "Email verified" });
		});

		it("fails when the token has expired", async () => {
			vi.mocked(tokenRepository.getTokenByToken).mockResolvedValue(tokenRecord({ expires_at: NOW_S - 1 }));
			vi.mocked(userRepository.getUserById).mockResolvedValue(repoUser());

			const result = await service.completeVerification("abc");

			expect(result).toEqual({ Success: false, Message: "Token expired" });
			expect(userRepository.verifyEmailIfCurrent).not.toHaveBeenCalled();
		});

		// An email change deletes the links in flight. If it lands, and is
		// changed back, after the token was read, there is nothing left to use.
		it("fails when the token was used or revoked after it was read", async () => {
			vi.mocked(tokenRepository.getTokenByToken).mockResolvedValue(tokenRecord());
			vi.mocked(tokenRepository.consumeToken).mockResolvedValue(false);

			const result = await service.completeVerification("abc");

			expect(result).toEqual({ Success: false, Message: "This verification link is no longer valid. Send a new one from Settings." });
			expect(userRepository.verifyEmailIfCurrent).not.toHaveBeenCalled();
		});

		it("verifies the email and clears the token on success", async () => {
			vi.mocked(tokenRepository.getTokenByToken).mockResolvedValue(tokenRecord());
			vi.mocked(userRepository.getUserById).mockResolvedValue(repoUser());

			vi.mocked(tokenRepository.consumeToken).mockResolvedValue(true);
			vi.mocked(userRepository.verifyEmailIfCurrent).mockResolvedValue(true);

			const result = await service.completeVerification("abc");

			expect(result).toEqual({ Success: true, Message: "Email verified" });
			expect(tokenRepository.consumeToken).toHaveBeenCalledWith(1, NOW_S);
			expect(userRepository.verifyEmailIfCurrent).toHaveBeenCalledWith(7, "sean@example.com");
			// The token row before the user row: the order account deletion and
			// an email change lock them in.
			expect(vi.mocked(tokenRepository.consumeToken).mock.invocationCallOrder[0]!)
				.toBeLessThan(vi.mocked(userRepository.verifyEmailIfCurrent).mock.invocationCallOrder[0]!);
			expect(transactionManager.run).toHaveBeenCalledTimes(1);
			expect(tokenRepository.deleteExpiredOrById).toHaveBeenCalledTimes(1);
			expect(tokenRepository.deleteExpiredOrById).toHaveBeenCalledWith(1, NOW_S);
		});
	});

	const deletionTokenRecord = (overrides: Partial<AccountDeletionToken> = {}): AccountDeletionToken => ({
		id: 1,
		user_id: 7,
		token: "fixed-token-0000-0000-0000-000000000000",
		expires_at: NOW_S + 3600,
		...overrides,
	});

	describe("sendAccountDeletionEmail", () => {
		it("creates a 1-hour token, emails the user, and returns true", async () => {
			vi.mocked(userRepository.getUserById).mockResolvedValue(repoUser());

			const result = await service.sendAccountDeletionEmail(7);

			expect(result).toBe(true);
			expect(userRepository.lockUserAuthTokens).toHaveBeenCalledWith(7);
			expect(accountDeletionTokenRepository.createToken).toHaveBeenCalledTimes(1);
			expect(accountDeletionTokenRepository.createToken).toHaveBeenCalledWith({
				user_id: 7,
				token: "fixed-token-0000-0000-0000-000000000000",
				expires_at: NOW_S + 60 * 60,
				active: false,
			});
			expect(sendMock).toHaveBeenCalledTimes(1);
			expect(accountDeletionTokenRepository.activateByToken).toHaveBeenCalledWith("fixed-token-0000-0000-0000-000000000000");
		});

		it("returns false when the user does not exist", async () => {
			vi.mocked(userRepository.getUserById).mockResolvedValue(null);

			expect(await service.sendAccountDeletionEmail(7)).toBe(false);
			expect(accountDeletionTokenRepository.createToken).not.toHaveBeenCalled();
			expect(sendMock).not.toHaveBeenCalled();
		});

		it("returns false and keeps recipient details out of provider error logs", async () => {
			vi.mocked(userRepository.getUserById).mockResolvedValue(repoUser());
			const log = vi.spyOn(console, "error").mockImplementation(() => {});
			sendMock.mockResolvedValue({
				error: { name: "validation_error", statusCode: 422, message: "Delivery to sean@example.com failed" },
			});

			expect(await service.sendAccountDeletionEmail(7)).toBe(false);
			expect(console.log).not.toHaveBeenCalled();
			expect(log.mock.calls).toEqual([[{
				name: "Error",
				message: "Could not send account deletion email",
				code: 422,
				requestId: null,
			}]]);
			expect(accountDeletionTokenRepository.deleteByToken).toHaveBeenCalledWith("fixed-token-0000-0000-0000-000000000000");
		});

		it("removes the token and reports failure when the send request throws", async () => {
			vi.spyOn(console, "error").mockImplementation(() => {});
			vi.mocked(userRepository.getUserById).mockResolvedValue(repoUser());
			sendMock.mockRejectedValue(new Error("network down"));

			expect(await service.sendAccountDeletionEmail(7)).toBe(false);
			expect(accountDeletionTokenRepository.deleteByToken).toHaveBeenCalledWith("fixed-token-0000-0000-0000-000000000000");
		});

		it("reports failure without writing a token when no API key is configured", async () => {
			vi.stubEnv("RESEND_API_KEY", "");
			vi.mocked(userRepository.getUserById).mockResolvedValue(repoUser());

			expect(await service.sendAccountDeletionEmail(7)).toBe(false);
			expect(accountDeletionTokenRepository.createToken).not.toHaveBeenCalled();
			expect(sendMock).not.toHaveBeenCalled();
		});
	});

	describe("verifyAccountDeletionToken", () => {
		it("fails when no token is provided", async () => {
			const result = await service.verifyAccountDeletionToken(7, null);

			expect(result).toEqual({ Success: false, Message: "Token not provided" });
			expect(accountDeletionTokenRepository.getTokenByToken).not.toHaveBeenCalled();
		});

		it("fails when the token is not found", async () => {
			vi.mocked(accountDeletionTokenRepository.getTokenByToken).mockResolvedValue(null);

			const result = await service.verifyAccountDeletionToken(7, "abc");

			expect(result.Success).toBe(false);
		});

		it("fails when the token belongs to a different user", async () => {
			vi.mocked(accountDeletionTokenRepository.getTokenByToken).mockResolvedValue(deletionTokenRecord({ user_id: 8 }));

			const result = await service.verifyAccountDeletionToken(7, "abc");

			expect(result.Success).toBe(false);
		});

		it("fails when the token has expired", async () => {
			vi.mocked(accountDeletionTokenRepository.getTokenByToken).mockResolvedValue(deletionTokenRecord({ expires_at: NOW_S - 1 }));

			const result = await service.verifyAccountDeletionToken(7, "abc");

			expect(result).toEqual({ Success: false, Message: "Token expired" });
		});

		it("succeeds for a live token owned by the user, trimming pasted whitespace", async () => {
			vi.mocked(accountDeletionTokenRepository.getTokenByToken).mockResolvedValue(deletionTokenRecord());

			const result = await service.verifyAccountDeletionToken(7, "  abc  ");

			expect(result).toEqual({ Success: true, Message: "Token valid" });
			expect(accountDeletionTokenRepository.getTokenByToken).toHaveBeenCalledWith("abc");
		});
	});
});
