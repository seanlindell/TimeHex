import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { PasswordResetService } from "~~/app/utils/server/services/PasswordResetService";
import { mockApiKeyRepository,
	mockOAuthRepository, mockAppleRefreshTokenRepository, mockEmailChangeRequestRepository, mockPasswordResetTokenRepository, mockTransactionManager, mockUserRepository } from "../helpers/mocks";
import type { IApiKeyRepository } from "~~/app/utils/server/repositories/interfaces/IApiKeyRepository";
import type { IEmailChangeRequestRepository } from "~~/app/utils/server/repositories/interfaces/IEmailChangeRequestRepository";
import type { IPasswordResetTokenRepository } from "~~/app/utils/server/repositories/interfaces/IPasswordResetTokenRepository";
import type { IUserRepository } from "~~/app/utils/server/repositories/interfaces/IUserRepository";
import type { ITransactionManager } from "~~/app/utils/server/interfaces/ITransactionManager";
import type { PasswordResetToken } from "~~/shared/types/repository/PasswordResetToken";
import type { User as RepositoryUser } from "~~/shared/types/repository/User";

const { sendMock } = vi.hoisted(() => ({ sendMock: vi.fn() }));

vi.mock("resend", () => ({
	Resend: class {
		emails = { send: sendMock };
	},
}));

describe("PasswordResetService", () => {
	let tokenRepository: IPasswordResetTokenRepository;
	let userRepository: IUserRepository;
	let apiKeyRepository: IApiKeyRepository;
	let oauthRepository: ReturnType<typeof mockOAuthRepository>;
	let emailChangeRequestRepository: IEmailChangeRequestRepository;
	let appleRefreshTokenRepository: ReturnType<typeof mockAppleRefreshTokenRepository>;
	let transactionManager: ITransactionManager;
	let service: PasswordResetService;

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
		tokenRepository = mockPasswordResetTokenRepository();
		userRepository = mockUserRepository();
		apiKeyRepository = mockApiKeyRepository();
		oauthRepository = mockOAuthRepository();
		transactionManager = mockTransactionManager();
		emailChangeRequestRepository = mockEmailChangeRequestRepository();
		appleRefreshTokenRepository = mockAppleRefreshTokenRepository();
		service = new PasswordResetService({
			passwordResetTokenRepository: tokenRepository,
			userRepository,
			apiKeyRepository,
			oauthRepository,
			emailChangeRequestRepository,
			appleRefreshTokenRepository,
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

	const tokenRecord = (overrides: Partial<PasswordResetToken> = {}): PasswordResetToken => ({
		id: 1,
		user_id: 7,
		token: "fixed-token-0000-0000-0000-000000000000",
		expires_at: NOW_S + 3600,
		...overrides,
	});

	describe("sendPasswordResetEmail", () => {
		it("returns false and sends nothing when the user does not exist", async () => {
			vi.mocked(userRepository.getUserByEmail).mockResolvedValue(null);

			expect(await service.sendPasswordResetEmail("ghost@example.com")).toBe(false);
			expect(tokenRepository.createToken).not.toHaveBeenCalled();
			expect(sendMock).not.toHaveBeenCalled();
		});

		// #287, ACC-5: the link proves the mailbox, so an account whose
		// address was never verified can recover its password too.
		it("sends the reset to an account whose email is not verified", async () => {
			vi.mocked(userRepository.getUserByEmail).mockResolvedValue(repoUser({ email_verified: false }));
			vi.mocked(userRepository.getUserById).mockResolvedValue(repoUser({ email_verified: false }));

			expect(await service.sendPasswordResetEmail("sean@example.com")).toBe(true);
			expect(sendMock).toHaveBeenCalledWith(expect.objectContaining({ to: ["sean@example.com"] }));
			expect(tokenRepository.activateByToken).toHaveBeenCalledTimes(1);
		});

		it("creates an inactive 1-hour token under the auth-token lock, sends the email, and activates it", async () => {
			vi.mocked(userRepository.getUserByEmail).mockResolvedValue(repoUser());
			vi.mocked(userRepository.getUserById).mockResolvedValue(repoUser());

			const result = await service.sendPasswordResetEmail("sean@example.com");

			expect(result).toBe(true);
			expect(userRepository.lockUserAuthTokens).toHaveBeenCalledWith(7);
			expect(tokenRepository.createToken).toHaveBeenCalledWith({
				user_id: 7,
				token: "fixed-token-0000-0000-0000-000000000000",
				expires_at: NOW_S + 60 * 60 * 1,
				active: false,
			});
			expect(sendMock).toHaveBeenCalledTimes(1);
			expect(tokenRepository.activateByToken).toHaveBeenCalledWith("fixed-token-0000-0000-0000-000000000000");
		});

		it("normalizes the lookup and recipient email and tolerates legacy case canonicalization", async () => {
			vi.mocked(userRepository.getUserByEmail).mockResolvedValue(repoUser({ email: " Sean@Example.com " }));
			vi.mocked(userRepository.getUserById).mockResolvedValue(repoUser({ email: "sean@example.com" }));

			const result = await service.sendPasswordResetEmail("  SEAN@EXAMPLE.COM ");

			expect(result).toBe(true);
			expect(userRepository.getUserByEmail).toHaveBeenCalledWith("sean@example.com");
			expect(sendMock).toHaveBeenCalledWith(expect.objectContaining({ to: ["sean@example.com"] }));
		});

		it("aborts without inserting or sending when the account email changed before the lock was acquired", async () => {
			vi.mocked(userRepository.getUserByEmail).mockResolvedValue(repoUser({ email: "old@example.com" }));
			vi.mocked(userRepository.getUserById).mockResolvedValue(repoUser({ email: "new@example.com", email_verified: false }));

			expect(await service.sendPasswordResetEmail("old@example.com")).toBe(false);
			expect(userRepository.lockUserAuthTokens).toHaveBeenCalledWith(7);
			expect(tokenRepository.createToken).not.toHaveBeenCalled();
			expect(sendMock).not.toHaveBeenCalled();
		});

		it("returns false and keeps recipient details out of provider error logs", async () => {
			vi.mocked(userRepository.getUserByEmail).mockResolvedValue(repoUser());
			vi.mocked(userRepository.getUserById).mockResolvedValue(repoUser());
			const log = vi.spyOn(console, "error").mockImplementation(() => {});
			sendMock.mockResolvedValue({
				error: { name: "validation_error", statusCode: 422, message: "Delivery to sean@example.com failed" },
			});

			expect(await service.sendPasswordResetEmail("sean@example.com")).toBe(false);
			expect(console.log).not.toHaveBeenCalled();
			expect(log.mock.calls).toEqual([[{
				name: "Error",
				message: "Could not send password reset email",
				code: 422,
				requestId: null,
			}]]);
			// DAT-16: a link the user never received is never activated and is cleaned up.
			expect(tokenRepository.activateByToken).not.toHaveBeenCalled();
			expect(tokenRepository.deleteByToken).toHaveBeenCalledWith("fixed-token-0000-0000-0000-000000000000");
		});

		it("removes the token and reports failure when the send request throws", async () => {
			vi.spyOn(console, "error").mockImplementation(() => {});
			vi.mocked(userRepository.getUserByEmail).mockResolvedValue(repoUser());
			vi.mocked(userRepository.getUserById).mockResolvedValue(repoUser());
			sendMock.mockRejectedValue(new Error("network down"));

			expect(await service.sendPasswordResetEmail("sean@example.com")).toBe(false);
			expect(tokenRepository.activateByToken).not.toHaveBeenCalled();
			expect(tokenRepository.deleteByToken).toHaveBeenCalledWith("fixed-token-0000-0000-0000-000000000000");
		});

		it("keeps the token inactive and returns false when delivery fails and cleanup delete also fails", async () => {
			vi.spyOn(console, "error").mockImplementation(() => {});
			vi.mocked(userRepository.getUserByEmail).mockResolvedValue(repoUser());
			vi.mocked(userRepository.getUserById).mockResolvedValue(repoUser());
			sendMock.mockRejectedValue(new Error("network timeout"));
			vi.mocked(tokenRepository.deleteByToken).mockRejectedValue(new Error("db hiccup"));

			expect(await service.sendPasswordResetEmail("sean@example.com")).toBe(false);
			expect(tokenRepository.createToken).toHaveBeenCalledWith(expect.objectContaining({ active: false }));
			expect(tokenRepository.activateByToken).not.toHaveBeenCalled();
		});

		it("keeps the token when the email was sent", async () => {
			vi.mocked(userRepository.getUserByEmail).mockResolvedValue(repoUser());
			vi.mocked(userRepository.getUserById).mockResolvedValue(repoUser());

			expect(await service.sendPasswordResetEmail("sean@example.com")).toBe(true);
			expect(tokenRepository.deleteByToken).not.toHaveBeenCalled();
			expect(tokenRepository.activateByToken).toHaveBeenCalledWith("fixed-token-0000-0000-0000-000000000000");
		});

		it("reports failure without writing a token when no API key is configured", async () => {
			vi.stubEnv("RESEND_API_KEY", "");
			vi.mocked(userRepository.getUserByEmail).mockResolvedValue(repoUser());

			expect(await service.sendPasswordResetEmail("sean@example.com")).toBe(false);
			expect(tokenRepository.createToken).not.toHaveBeenCalled();
			expect(sendMock).not.toHaveBeenCalled();
		});
	});

	describe("sendPasswordResetEmailForUser", () => {
		it("targets the user by id without performing an email lookup", async () => {
			vi.mocked(userRepository.getUserById).mockResolvedValue(repoUser({ id: 9, email: " Sean@Example.com " }));

			expect(await service.sendPasswordResetEmailForUser(9)).toBe(true);
			expect(userRepository.getUserByEmail).not.toHaveBeenCalled();
			expect(userRepository.lockUserAuthTokens).toHaveBeenCalledWith(9);
			expect(tokenRepository.createToken).toHaveBeenCalledWith(expect.objectContaining({ user_id: 9 }));
			expect(sendMock).toHaveBeenCalledWith(expect.objectContaining({ to: ["sean@example.com"] }));
		});

		it("returns false when the account does not exist", async () => {
			vi.mocked(userRepository.getUserById).mockResolvedValue(null);
			expect(await service.sendPasswordResetEmailForUser(9)).toBe(false);
			expect(tokenRepository.createToken).not.toHaveBeenCalled();
		});

		it("sends to an account whose email is not verified (#287)", async () => {
			vi.mocked(userRepository.getUserById).mockResolvedValue(repoUser({ id: 9, email_verified: false }));
			expect(await service.sendPasswordResetEmailForUser(9)).toBe(true);
			expect(tokenRepository.createToken).toHaveBeenCalledWith(expect.objectContaining({ user_id: 9 }));
		});
	});

	describe("completePasswordReset", () => {
		it("fails when the token is not found", async () => {
			vi.mocked(tokenRepository.getTokenByToken).mockResolvedValue(null);

			const result = await service.completePasswordReset("abc", "newhash");

			expect(result.Success).toBe(false);
			expect(userRepository.resetPassword).not.toHaveBeenCalled();
			expect(apiKeyRepository.deleteApiKeysByUserId).not.toHaveBeenCalled();
		});

		it("fails when the token has expired", async () => {
			vi.mocked(tokenRepository.getTokenByToken).mockResolvedValue(tokenRecord({ expires_at: NOW_S - 1 }));

			const result = await service.completePasswordReset("abc", "newhash");

			expect(result).toEqual({ Success: false, Message: "Token expired" });
			expect(userRepository.resetPassword).not.toHaveBeenCalled();
			expect(apiKeyRepository.deleteApiKeysByUserId).not.toHaveBeenCalled();
		});

		it("consumes the token, voids the account's other links, resets the password and revokes every key in one transaction", async () => {
			vi.mocked(tokenRepository.getTokenByToken).mockResolvedValue(tokenRecord());
			vi.mocked(tokenRepository.consumeTokenForUser).mockResolvedValue(true);
			vi.mocked(userRepository.resetPassword).mockResolvedValue(1);
			vi.mocked(transactionManager.run).mockImplementation(async (work) => {
				expect(userRepository.lockUserAuthTokens).not.toHaveBeenCalled();
				expect(tokenRepository.consumeTokenForUser).not.toHaveBeenCalled();
				const value = await work();
				expect(userRepository.lockUserAuthTokens).toHaveBeenCalledWith(7);
				expect(tokenRepository.consumeTokenForUser).toHaveBeenCalledWith(7, 1);
				// Sets the hash, verifies the address and ends every session (#287)…
				expect(userRepository.resetPassword).toHaveBeenCalledWith(7, "newhash");
				// …and every API key, device and integration alike…
				expect(apiKeyRepository.deleteApiKeysByUserId).toHaveBeenCalledWith(7);
				expect(oauthRepository.deleteAllByUserId).toHaveBeenCalledWith(7);
				// …and withdraws a pending email change (#319).
				expect(emailChangeRequestRepository.deleteRequestsByUserId).toHaveBeenCalledWith(7);
				expect(appleRefreshTokenRepository.deleteTokensIfAppleUnlinked).toHaveBeenCalledWith(7);
				return value;
			});

			const result = await service.completePasswordReset("abc", "newhash");

			expect(result.Success).toBe(true);
			expect(transactionManager.run).toHaveBeenCalledTimes(1);
			expect(tokenRepository.deleteExpiredOrById).toHaveBeenCalledWith(1, NOW_S);
		});

		it("refuses without touching the password when the token was used meanwhile", async () => {
			vi.mocked(tokenRepository.getTokenByToken).mockResolvedValue(tokenRecord());
			vi.mocked(tokenRepository.consumeTokenForUser).mockResolvedValue(false);

			const result = await service.completePasswordReset("abc", "newhash");

			expect(result.Success).toBe(false);
			expect(userRepository.resetPassword).not.toHaveBeenCalled();
			expect(apiKeyRepository.deleteApiKeysByUserId).not.toHaveBeenCalled();
			expect(emailChangeRequestRepository.deleteRequestsByUserId).not.toHaveBeenCalled();
		});

		it("still reports success when the expired-link housekeeping fails after the commit", async () => {
			vi.spyOn(console, "error").mockImplementation(() => {});
			vi.mocked(tokenRepository.getTokenByToken).mockResolvedValue(tokenRecord());
			vi.mocked(tokenRepository.consumeTokenForUser).mockResolvedValue(true);
			vi.mocked(userRepository.resetPassword).mockResolvedValue(1);
			vi.mocked(tokenRepository.deleteExpiredOrById).mockRejectedValue(new Error("db hiccup"));

			expect((await service.completePasswordReset("abc", "newhash")).Success).toBe(true);
		});
	});

	it("links to the configured instance and sends from the configured sender", async () => {
		vi.stubEnv("APP_URL", "https://time.example.org/");
		vi.stubEnv("EMAIL_FROM", "TimeHex <time@example.org>");
		vi.mocked(userRepository.getUserByEmail).mockResolvedValue(repoUser());
		vi.mocked(userRepository.getUserById).mockResolvedValue(repoUser());

		await service.sendPasswordResetEmail("sean@example.com");

		const mail = sendMock.mock.calls[0]![0] as { from: string; html: string };
		expect(mail.html).toContain('href="https://time.example.org/resetpassword?token=');
		expect(mail.html).not.toContain("timehex.net");
		expect(mail.from).toBe("TimeHex <time@example.org>");
	});

	it("sends nothing and stores no link when APP_URL is unusable", async () => {
		vi.stubEnv("APP_URL", "time.example.org");
		vi.mocked(userRepository.getUserByEmail).mockResolvedValue(repoUser());

		expect(await service.sendPasswordResetEmail("sean@example.com")).toBe(false);
		expect(tokenRepository.createToken).not.toHaveBeenCalled();
		expect(sendMock).not.toHaveBeenCalled();
	});
});
