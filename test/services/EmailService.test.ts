import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { EmailService } from "~~/app/utils/server/services/EmailService";
import { mockEmailVerificationTokenRepository, mockUserRepository } from "../helpers/mocks";
import type { IEmailVerificationTokenRepository } from "~~/app/utils/server/repositories/interfaces/IEmailVerificationTokenRepository";
import type { IUserRepository } from "~~/app/utils/server/repositories/interfaces/IUserRepository";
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
	let userRepository: IUserRepository;
	let service: EmailService;

	const NOW_MS = Date.parse("2026-06-13T12:00:00.000Z");
	const NOW_S = Math.floor(NOW_MS / 1000);

	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date(NOW_MS));
		vi.spyOn(crypto, "randomUUID").mockReturnValue("fixed-token-0000-0000-0000-000000000000");
		vi.spyOn(console, "log").mockImplementation(() => {});
		sendMock.mockReset();
		sendMock.mockResolvedValue({ error: null });
		tokenRepository = mockEmailVerificationTokenRepository();
		userRepository = mockUserRepository();
		service = new EmailService({ emailVerificationTokenRepository: tokenRepository, userRepository });
	});

	afterEach(() => {
		vi.useRealTimers();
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

		it("returns false when the email provider reports an error", async () => {
			sendMock.mockResolvedValue({ error: { message: "nope" } });

			expect(await service.sendVerificationEmail(7, "sean@example.com")).toBe(false);
		});
	});

	describe("sendPasswordResetEmail", () => {
		it("returns false and sends nothing when the user does not exist", async () => {
			vi.mocked(userRepository.getUserByEmail).mockResolvedValue(null);

			expect(await service.sendPasswordResetEmail("ghost@example.com")).toBe(false);
			expect(tokenRepository.createToken).not.toHaveBeenCalled();
			expect(sendMock).not.toHaveBeenCalled();
		});

		it("returns false when the user's email is not verified", async () => {
			vi.mocked(userRepository.getUserByEmail).mockResolvedValue(repoUser({ email_verified: false }));

			expect(await service.sendPasswordResetEmail("sean@example.com")).toBe(false);
			expect(sendMock).not.toHaveBeenCalled();
		});

		it("creates a 1-hour token and sends the reset email for a verified user", async () => {
			vi.mocked(userRepository.getUserByEmail).mockResolvedValue(repoUser());

			const result = await service.sendPasswordResetEmail("sean@example.com");

			expect(result).toBe(true);
			expect(tokenRepository.createToken).toHaveBeenCalledWith({
				user_id: 7,
				sent_to: "sean@example.com",
				token: "fixed-token-0000-0000-0000-000000000000",
				expires_at: NOW_S + 60 * 60 * 1,
			});
			expect(sendMock).toHaveBeenCalledTimes(1);
		});

		it("returns false when the email provider reports an error", async () => {
			vi.mocked(userRepository.getUserByEmail).mockResolvedValue(repoUser());
			sendMock.mockResolvedValue({ error: { message: "nope" } });

			expect(await service.sendPasswordResetEmail("sean@example.com")).toBe(false);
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
	});

	describe("completePasswordReset", () => {
		it("fails when the token is not found", async () => {
			vi.mocked(tokenRepository.getTokenByToken).mockResolvedValue(null);

			const result = await service.completePasswordReset("abc", "newhash");

			expect(result.Success).toBe(false);
			expect(userRepository.updatePassword).not.toHaveBeenCalled();
		});

		it("fails when the token has expired", async () => {
			vi.mocked(tokenRepository.getTokenByToken).mockResolvedValue(tokenRecord({ expires_at: NOW_S - 1 }));

			const result = await service.completePasswordReset("abc", "newhash");

			expect(result).toEqual({ Success: false, Message: "Token expired" });
			expect(userRepository.updatePassword).not.toHaveBeenCalled();
		});

		it("updates the password and clears the token on success", async () => {
			vi.mocked(tokenRepository.getTokenByToken).mockResolvedValue(tokenRecord());

			const result = await service.completePasswordReset("abc", "newhash");

			expect(result.Success).toBe(true);
			expect(userRepository.updatePassword).toHaveBeenCalledWith(7, "newhash");
			expect(tokenRepository.deleteExpiredOrById).toHaveBeenCalledWith(1, NOW_S);
		});
	});
});
