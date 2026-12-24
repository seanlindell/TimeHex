import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { EmailService } from "~~/app/utils/server/services/EmailService";
import {
	mockEmailVerificationTokenRepository,
	mockAccountDeletionTokenRepository,
	mockPasswordResetTokenRepository,
	mockEmailChangeRequestRepository,
	mockUserRepository,
	mockTransactionManager,
} from "../helpers/mocks";
import type { IPasswordResetTokenRepository } from "~~/app/utils/server/repositories/interfaces/IPasswordResetTokenRepository";
import type { IEmailChangeRequestRepository } from "~~/app/utils/server/repositories/interfaces/IEmailChangeRequestRepository";
import type { EmailChangeRequest } from "~~/shared/types/repository/EmailChangeRequest";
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
	let passwordResetTokenRepository: IPasswordResetTokenRepository;
	let emailChangeRequestRepository: IEmailChangeRequestRepository;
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
		passwordResetTokenRepository = mockPasswordResetTokenRepository();
		emailChangeRequestRepository = mockEmailChangeRequestRepository();
		userRepository = mockUserRepository();
		transactionManager = mockTransactionManager();
		service = new EmailService({
			emailVerificationTokenRepository: tokenRepository,
			accountDeletionTokenRepository,
			passwordResetTokenRepository,
			emailChangeRequestRepository,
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
			expect(tokenRepository.deleteByToken).toHaveBeenCalledWith("abc");
			expect(tokenRepository.deleteExpired).not.toHaveBeenCalled();
		});

		it("reports a committed verification as done even when the expired-link cleanup fails", async () => {
			vi.mocked(tokenRepository.getTokenByToken).mockResolvedValue(tokenRecord());
			vi.mocked(tokenRepository.consumeToken).mockResolvedValue(true);
			vi.mocked(userRepository.verifyEmailIfCurrent).mockResolvedValue(true);
			vi.mocked(tokenRepository.deleteExpired).mockRejectedValue(new Error("statement timeout"));
			vi.spyOn(console, "error").mockImplementation(() => {});

			expect(await service.completeVerification("abc")).toEqual({ Success: true, Message: "Email verified" });
		});

		it("reports already verified when a previously used token is opened again (ACC-10)", async () => {
			vi.mocked(tokenRepository.getTokenByToken).mockResolvedValue(tokenRecord({ used_at: NOW_S - 60 }));
			vi.mocked(userRepository.getUserById).mockResolvedValue(repoUser({ email_verified: true }));

			const result = await service.completeVerification("abc");

			expect(result).toEqual({ Success: true, Message: "This email is already verified" });
			expect(tokenRepository.consumeToken).not.toHaveBeenCalled();
			expect(userRepository.verifyEmailIfCurrent).not.toHaveBeenCalled();
		});

		it("refuses a previously used token if the account email no longer matches or is unverified", async () => {
			vi.mocked(tokenRepository.getTokenByToken).mockResolvedValue(tokenRecord({ used_at: NOW_S - 60 }));
			vi.mocked(userRepository.getUserById).mockResolvedValue(repoUser({ email_verified: false }));

			const result = await service.completeVerification("abc");

			expect(result).toEqual({
				Success: false,
				Message: "This verification link is no longer valid. Send a new one from Settings.",
			});
		});

		it("reports already verified when a concurrent open consumed the token first", async () => {
			vi.mocked(tokenRepository.getTokenByToken)
				.mockResolvedValueOnce(tokenRecord())
				.mockResolvedValueOnce(tokenRecord({ used_at: NOW_S }));
			vi.mocked(tokenRepository.consumeToken).mockResolvedValue(false);
			vi.mocked(userRepository.getUserById).mockResolvedValue(repoUser({ email_verified: true }));

			const result = await service.completeVerification("abc");

			expect(result).toEqual({ Success: true, Message: "This email is already verified" });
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
			expect(tokenRepository.deleteExpired).toHaveBeenCalledTimes(1);
			expect(tokenRepository.deleteExpired).toHaveBeenCalledWith(NOW_S);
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

	// #319: an email change waits for the new address to confirm it.
	describe("pending email change", () => {
		const change = {
			OldEmail: "sean@example.com",
			NewEmail: "new@example.com",
			Token: "confirm-token",
			CancelToken: "cancel-token",
			ExpiresAt: NOW_S + 86_400,
		};
		const request = (overrides: Partial<EmailChangeRequest> = {}): EmailChangeRequest => ({
			id: 3,
			user_id: 7,
			old_email: "sean@example.com",
			new_email: "new@example.com",
			token: "digest",
			cancel_token: "cancel-digest",
			expires_at: NOW_S + 600,
			active: true,
			...overrides,
		});

		describe("sendEmailChangeConfirmation", () => {
			it("mails the confirmation to the new address, activates the request, then notifies the old address", async () => {
				expect(await service.sendEmailChangeConfirmation(change)).toBe(true);

				expect(sendMock).toHaveBeenCalledTimes(2);
				const [confirmation] = sendMock.mock.calls[0]!;
				expect(confirmation.to).toEqual(["new@example.com"]);
				expect(confirmation.html).toContain("/confirmemailchange?token=confirm-token");
				expect(confirmation.html).not.toContain("cancel-token");
				const [notice] = sendMock.mock.calls[1]!;
				expect(notice.to).toEqual(["sean@example.com"]);
				expect(notice.html).toContain("/cancelemailchange?token=cancel-token");
				expect(notice.html).not.toContain("confirm-token");
				expect(emailChangeRequestRepository.activateByToken).toHaveBeenCalledWith("confirm-token");
				const activatedAt = vi.mocked(emailChangeRequestRepository.activateByToken).mock.invocationCallOrder[0]!;
				expect(activatedAt).toBeLessThan(sendMock.mock.invocationCallOrder[1]!);
			});

			it("escapes the addresses it writes into the mail", async () => {
				await service.sendEmailChangeConfirmation({ ...change, NewEmail: "<b>x</b>@example.com" });

				expect(sendMock.mock.calls[0]![0].html).toContain("&lt;b&gt;x&lt;/b&gt;@example.com");
				expect(sendMock.mock.calls[0]![0].html).not.toContain("<b>x</b>");
			});

			it("removes the request and reports failure when the confirmation is refused", async () => {
				vi.spyOn(console, "error").mockImplementation(() => {});
				sendMock.mockResolvedValue({ error: { message: "refused" } });

				expect(await service.sendEmailChangeConfirmation(change)).toBe(false);

				expect(emailChangeRequestRepository.deleteByToken).toHaveBeenCalledWith("confirm-token");
				expect(emailChangeRequestRepository.activateByToken).not.toHaveBeenCalled();
				expect(sendMock).toHaveBeenCalledTimes(1);
			});

			it("removes the request without sending when email is not configured", async () => {
				vi.stubEnv("RESEND_API_KEY", "");

				expect(await service.sendEmailChangeConfirmation(change)).toBe(false);

				expect(sendMock).not.toHaveBeenCalled();
				expect(emailChangeRequestRepository.deleteByToken).toHaveBeenCalledWith("confirm-token");
			});

			it("sends no notice when the request was replaced while the confirmation went out", async () => {
				vi.mocked(emailChangeRequestRepository.activateByToken).mockResolvedValue(false);

				expect(await service.sendEmailChangeConfirmation(change)).toBe(false);

				expect(sendMock).toHaveBeenCalledTimes(1);
			});

			it("keeps the request when only the notice to the old address fails", async () => {
				vi.spyOn(console, "error").mockImplementation(() => {});
				sendMock.mockResolvedValueOnce({ error: null }).mockRejectedValueOnce(new Error("old mailbox gone"));

				expect(await service.sendEmailChangeConfirmation(change)).toBe(true);

				expect(emailChangeRequestRepository.deleteByToken).not.toHaveBeenCalled();
			});

			it("sends no notice to a legacy address that is not a valid one", async () => {
				expect(await service.sendEmailChangeConfirmation({ ...change, OldEmail: "" })).toBe(true);

				expect(sendMock).toHaveBeenCalledTimes(1);
			});
		});

		describe("confirmEmailChange", () => {
			beforeEach(() => {
				vi.mocked(emailChangeRequestRepository.getRequestByToken).mockResolvedValue(request());
				vi.mocked(userRepository.getUserByIdForUpdate).mockResolvedValue(repoUser());
				vi.mocked(userRepository.getOtherUserByEmail).mockResolvedValue([]);
				vi.mocked(userRepository.updateUserProfile).mockResolvedValue("updated");
			});

			it("moves the account to the new address, verified, and ends the old address's links in one transaction", async () => {
				vi.mocked(transactionManager.run).mockImplementation(async (work) => {
					expect(userRepository.updateUserProfile).not.toHaveBeenCalled();
					const value = await work();
					expect(userRepository.lockUserAuthTokens).toHaveBeenCalledWith(7);
					expect(emailChangeRequestRepository.consumeRequest).toHaveBeenCalledWith(3, NOW_S);
					expect(tokenRepository.deleteTokensByUserId).toHaveBeenCalledWith(7);
					expect(passwordResetTokenRepository.deleteTokensByUserId).toHaveBeenCalledWith(7);
					expect(accountDeletionTokenRepository.deleteTokensByUserId).toHaveBeenCalledWith(7);
					expect(userRepository.updateUserProfile).toHaveBeenCalledWith(7, { email: "new@example.com", email_verified: true });
					return value;
				});

				expect(await service.confirmEmailChange("confirm-token")).toEqual({ Success: true, Message: "Email changed" });
				expect(emailChangeRequestRepository.getRequestByToken).toHaveBeenCalledWith("confirm-token");
				expect(emailChangeRequestRepository.deleteExpired).toHaveBeenCalledWith(NOW_S);
				// Sessions stay: the owner asked for this and the new mailbox confirmed it.
				expect(userRepository.endSessions).not.toHaveBeenCalled();
			});

			// Token tables before the user row, as verification takes them,
			// so a confirmation and a verification cannot deadlock.
			it("consumes the request and deletes the old address's links before locking the user row", async () => {
				await service.confirmEmailChange("confirm-token");

				const lockAt = vi.mocked(userRepository.lockUserAuthTokens).mock.invocationCallOrder[0]!;
				const consumeAt = vi.mocked(emailChangeRequestRepository.consumeRequest).mock.invocationCallOrder[0]!;
				const userAt = vi.mocked(userRepository.getUserByIdForUpdate).mock.invocationCallOrder[0]!;
				const tokenTables = [
					tokenRepository.deleteTokensByUserId,
					passwordResetTokenRepository.deleteTokensByUserId,
					accountDeletionTokenRepository.deleteTokensByUserId,
				].map((method) => vi.mocked(method).mock.invocationCallOrder[0]!);
				expect(lockAt).toBeLessThan(consumeAt);
				for (const deletedAt of tokenTables) {
					expect(consumeAt).toBeLessThan(deletedAt);
					expect(deletedAt).toBeLessThan(userAt);
				}
			});

			it("refuses a missing or unknown token", async () => {
				expect((await service.confirmEmailChange(null)).Success).toBe(false);
				vi.mocked(emailChangeRequestRepository.getRequestByToken).mockResolvedValue(null);
				expect((await service.confirmEmailChange("nope")).Success).toBe(false);
				expect(userRepository.updateUserProfile).not.toHaveBeenCalled();
			});

			it("refuses an expired link", async () => {
				vi.mocked(emailChangeRequestRepository.getRequestByToken).mockResolvedValue(request({ expires_at: NOW_S }));

				const result = await service.confirmEmailChange("confirm-token");

				expect(result.Success).toBe(false);
				expect(result.Message).toMatch(/expired/);
				expect(transactionManager.run).not.toHaveBeenCalled();
			});

			it("refuses a request replaced, cancelled or used since it was read", async () => {
				vi.mocked(emailChangeRequestRepository.consumeRequest).mockResolvedValue(false);

				expect((await service.confirmEmailChange("confirm-token")).Success).toBe(false);
				expect(userRepository.updateUserProfile).not.toHaveBeenCalled();
				expect(tokenRepository.deleteTokensByUserId).not.toHaveBeenCalled();
			});

			it("refuses when the account's address is no longer the one the change was asked from", async () => {
				vi.mocked(userRepository.getUserByIdForUpdate).mockResolvedValue(repoUser({ email: "elsewhere@example.com" }));

				expect((await service.confirmEmailChange("confirm-token")).Success).toBe(false);
				expect(userRepository.updateUserProfile).not.toHaveBeenCalled();
			});

			it("refuses an address another account has taken meanwhile", async () => {
				vi.mocked(userRepository.getOtherUserByEmail).mockResolvedValue([repoUser({ id: 9, email: "new@example.com" })]);

				const result = await service.confirmEmailChange("confirm-token");

				expect(result).toMatchObject({ Success: false, Message: expect.stringMatching(/Another account/) });
				expect(userRepository.updateUserProfile).not.toHaveBeenCalled();
			});

			it("rolls back and refuses when the unique index catches a race", async () => {
				vi.mocked(userRepository.updateUserProfile).mockResolvedValue("email_taken");

				const result = await service.confirmEmailChange("confirm-token");

				expect(result).toMatchObject({ Success: false, Message: expect.stringMatching(/Another account/) });
			});
		});

		describe("cancelEmailChangeByLink", () => {
			beforeEach(() => {
				vi.mocked(emailChangeRequestRepository.getRequestByCancelToken).mockResolvedValue(request());
				vi.mocked(emailChangeRequestRepository.deleteByCancelToken).mockResolvedValue(7);
				vi.mocked(userRepository.getUserByIdForUpdate).mockResolvedValue(repoUser());
				vi.mocked(userRepository.endSessions).mockResolvedValue(2);
			});

			it("withdraws the change and ends every session, under the auth-token lock", async () => {
				expect(await service.cancelEmailChangeByLink("cancel-token")).toEqual({ Success: true, Message: "Email change cancelled" });

				expect(emailChangeRequestRepository.deleteByCancelToken).toHaveBeenCalledWith("cancel-token");
				expect(userRepository.endSessions).toHaveBeenCalledWith(7);
				const lockAt = vi.mocked(userRepository.lockUserAuthTokens).mock.invocationCallOrder[0]!;
				const deleteAt = vi.mocked(emailChangeRequestRepository.deleteByCancelToken).mock.invocationCallOrder[0]!;
				expect(lockAt).toBeLessThan(deleteAt);
			});

			it("still cancels an expired request: whoever asked may still be signed in", async () => {
				vi.mocked(emailChangeRequestRepository.getRequestByCancelToken).mockResolvedValue(request({ expires_at: NOW_S - 10 }));

				expect((await service.cancelEmailChangeByLink("cancel-token")).Success).toBe(true);
				expect(userRepository.endSessions).toHaveBeenCalledWith(7);
			});

			it("says there is nothing to cancel, and signs no one out, for an unknown or used link", async () => {
				vi.mocked(emailChangeRequestRepository.getRequestByCancelToken).mockResolvedValue(null);

				expect((await service.cancelEmailChangeByLink("cancel-token")).Success).toBe(false);
				expect((await service.cancelEmailChangeByLink(null)).Success).toBe(false);
				expect(userRepository.endSessions).not.toHaveBeenCalled();
			});

			it("signs no one out when the account has left the address the notice went to", async () => {
				vi.mocked(userRepository.getUserByIdForUpdate).mockResolvedValue(repoUser({ email: "new@example.com" }));

				expect((await service.cancelEmailChangeByLink("cancel-token")).Success).toBe(false);
				expect(userRepository.endSessions).not.toHaveBeenCalled();
			});
		});
	});

	describe("instance address and sender", () => {
		const mails = () => sendMock.mock.calls.map((call) => call[0] as { from: string; html: string });

		const sendEveryEmail = async () => {
			vi.mocked(userRepository.getUserById).mockResolvedValue(repoUser());
			vi.mocked(emailChangeRequestRepository.activateByToken).mockResolvedValue(true);
			await service.sendVerificationEmail(7, "sean@example.com");
			await service.sendEmailChangeConfirmation({
				Token: "confirm-token",
				CancelToken: "cancel-token",
				OldEmail: "sean@example.com",
				NewEmail: "new@example.com",
			});
			await service.sendAccountDeletionEmail(7);
			expect(mails()).toHaveLength(4);
		};

		it("uses the configured address and sender in every email", async () => {
			vi.stubEnv("APP_URL", "https://time.example.org");
			vi.stubEnv("EMAIL_FROM", "TimeHex <time@example.org>");

			await sendEveryEmail();

			const [verification, confirmation, notice] = mails();
			expect(verification!.html).toContain('href="https://time.example.org/verifyemail?token=');
			expect(confirmation!.html).toContain('href="https://time.example.org/confirmemailchange?token=confirm-token"');
			expect(notice!.html).toContain('href="https://time.example.org/cancelemailchange?token=cancel-token"');
			for (const mail of mails()) {
				expect(mail.from).toBe("TimeHex <time@example.org>");
				expect(mail.html).not.toContain("timehex.net");
			}
		});

		it("keeps the hosted instance's values when they are unset", async () => {
			vi.stubEnv("APP_URL", "");
			vi.stubEnv("EMAIL_FROM", "");

			await sendEveryEmail();

			expect(mails()[0]!.html).toContain('href="https://timehex.net/verifyemail?token=');
			for (const mail of mails()) {
				expect(mail.from).toBe("TimeHex <timehex@notifications.timehex.net>");
			}
		});
	});
});
