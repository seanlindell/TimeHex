import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { EmailService } from "~~/app/utils/server/services/EmailService";
import { mockEmailVerificationTokenRepository, mockAccountDeletionTokenRepository, mockUserRepository } from "../helpers/mocks";
import type { IEmailVerificationTokenRepository } from "~~/app/utils/server/repositories/interfaces/IEmailVerificationTokenRepository";
import type { IAccountDeletionTokenRepository } from "~~/app/utils/server/repositories/interfaces/IAccountDeletionTokenRepository";
import type { IUserRepository } from "~~/app/utils/server/repositories/interfaces/IUserRepository";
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
		// The account is unverified and still at the mailed address unless a
		// test says otherwise, so a successful send is reported as one.
		vi.mocked(userRepository.markVerificationEmailSent).mockResolvedValue(true);
		vi.mocked(userRepository.setEmailVerified).mockResolvedValue(true);
		service = new EmailService({ emailVerificationTokenRepository: tokenRepository, accountDeletionTokenRepository, userRepository });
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
		it("creates a 6-hour token, sends the email, and returns true", async () => {
			const result = await service.sendVerificationEmail(7, "sean@example.com");

			expect(result).toBe(true);
			expect(tokenRepository.createToken).toHaveBeenCalledTimes(1);
			expect(tokenRepository.createToken).toHaveBeenCalledWith({
				user_id: 7,
				sent_to: "sean@example.com",
				token: "fixed-token-0000-0000-0000-000000000000",
				expires_at: NOW_S + 60 * 60 * 6,
			});
			expect(sendMock).toHaveBeenCalledTimes(1);
		});

		it("starts the stale-account purge clock, because the user now has something to act on", async () => {
			await service.sendVerificationEmail(7, "sean@example.com");

			expect(userRepository.markVerificationEmailSent).toHaveBeenCalledWith(7, "sean@example.com");
		});

		it("reports failure when the mail went out but nothing could be stamped", async () => {
			// The address changed under us, the account verified meanwhile, or
			// the sweep took an already-eligible account while Resend was being
			// called. In every case the link is useless, so "sent" would be a lie.
			vi.mocked(userRepository.markVerificationEmailSent).mockResolvedValue(false);

			expect(await service.sendVerificationEmail(7, "sean@example.com")).toBe(false);
		});

		it("returns false when the email provider reports an error", async () => {
			sendMock.mockResolvedValue({ error: { message: "nope" } });

			expect(await service.sendVerificationEmail(7, "sean@example.com")).toBe(false);
		});

		it("leaves the purge clock unstarted when the send fails", async () => {
			// Nothing reached the user, so nothing may be counted against them:
			// an unstamped account is never picked up by the sweep.
			sendMock.mockResolvedValue({ error: { message: "nope" } });

			await service.sendVerificationEmail(7, "sean@example.com");

			expect(userRepository.markVerificationEmailSent).not.toHaveBeenCalled();
		});

		it("reports failure without writing a token when no API key is configured", async () => {
			vi.stubEnv("RESEND_API_KEY", "");

			expect(await service.sendVerificationEmail(7, "sean@example.com")).toBe(false);
			expect(tokenRepository.createToken).not.toHaveBeenCalled();
			expect(sendMock).not.toHaveBeenCalled();
			expect(userRepository.markVerificationEmailSent).not.toHaveBeenCalled();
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
			expect(userRepository.setEmailVerified).not.toHaveBeenCalled();
		});

		it("fails when the account email no longer matches the address the token was sent to", async () => {
			vi.mocked(tokenRepository.getTokenByToken).mockResolvedValue(tokenRecord({ sent_to: "old@example.com" }));
			vi.mocked(userRepository.getUserById).mockResolvedValue(repoUser({ email: "new@example.com" }));

			const result = await service.completeVerification("abc");

			expect(result).toEqual({
				Success: false,
				Message: "This account's email does not match the email the verification token was sent to",
			});
			expect(userRepository.setEmailVerified).not.toHaveBeenCalled();
		});

		it("fails when the token has expired", async () => {
			vi.mocked(tokenRepository.getTokenByToken).mockResolvedValue(tokenRecord({ expires_at: NOW_S - 1 }));
			vi.mocked(userRepository.getUserById).mockResolvedValue(repoUser());

			const result = await service.completeVerification("abc");

			expect(result).toEqual({ Success: false, Message: "Token expired" });
			expect(userRepository.setEmailVerified).not.toHaveBeenCalled();
		});

		it("verifies the email and clears the token on success", async () => {
			vi.mocked(tokenRepository.getTokenByToken).mockResolvedValue(tokenRecord());
			vi.mocked(userRepository.getUserById).mockResolvedValue(repoUser());

			const result = await service.completeVerification("abc");

			expect(result).toEqual({ Success: true, Message: "Email verified" });
			expect(userRepository.setEmailVerified).toHaveBeenCalledWith(7, true);
			expect(tokenRepository.deleteExpiredOrById).toHaveBeenCalledTimes(1);
			expect(tokenRepository.deleteExpiredOrById).toHaveBeenCalledWith(1, NOW_S);
		});

		it("fails when the account vanished between reading the token and verifying", async () => {
			// The stale-account sweep can take an account whose window closed
			// before the click landed. There is nothing to verify then, and the
			// token is left alone — deleting it would be tidying a corpse.
			vi.mocked(tokenRepository.getTokenByToken).mockResolvedValue(tokenRecord());
			vi.mocked(userRepository.getUserById).mockResolvedValue(repoUser());
			vi.mocked(userRepository.setEmailVerified).mockResolvedValue(false);

			const result = await service.completeVerification("abc");

			expect(result).toEqual({ Success: false, Message: "This account no longer exists" });
			expect(tokenRepository.deleteExpiredOrById).not.toHaveBeenCalled();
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
			expect(accountDeletionTokenRepository.createToken).toHaveBeenCalledTimes(1);
			expect(accountDeletionTokenRepository.createToken).toHaveBeenCalledWith({
				user_id: 7,
				token: "fixed-token-0000-0000-0000-000000000000",
				expires_at: NOW_S + 60 * 60,
			});
			expect(sendMock).toHaveBeenCalledTimes(1);
		});

		it("returns false when the user does not exist", async () => {
			vi.mocked(userRepository.getUserById).mockResolvedValue(null);

			expect(await service.sendAccountDeletionEmail(7)).toBe(false);
			expect(accountDeletionTokenRepository.createToken).not.toHaveBeenCalled();
			expect(sendMock).not.toHaveBeenCalled();
		});

		it("returns false when the email provider reports an error", async () => {
			vi.mocked(userRepository.getUserById).mockResolvedValue(repoUser());
			sendMock.mockResolvedValue({ error: { message: "nope" } });

			expect(await service.sendAccountDeletionEmail(7)).toBe(false);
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
