import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { PasswordResetService } from "~~/app/utils/server/services/PasswordResetService";
import { mockPasswordResetTokenRepository, mockUserRepository } from "../helpers/mocks";
import type { IPasswordResetTokenRepository } from "~~/app/utils/server/repositories/interfaces/IPasswordResetTokenRepository";
import type { IUserRepository } from "~~/app/utils/server/repositories/interfaces/IUserRepository";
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
		service = new PasswordResetService({ passwordResetTokenRepository: tokenRepository, userRepository });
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
				token: "fixed-token-0000-0000-0000-000000000000",
				expires_at: NOW_S + 60 * 60 * 1,
			});
			expect(sendMock).toHaveBeenCalledTimes(1);
		});

		it("returns false and keeps recipient details out of provider error logs", async () => {
			vi.mocked(userRepository.getUserByEmail).mockResolvedValue(repoUser());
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
		});

		it("reports failure without writing a token when no API key is configured", async () => {
			vi.stubEnv("RESEND_API_KEY", "");
			vi.mocked(userRepository.getUserByEmail).mockResolvedValue(repoUser());

			expect(await service.sendPasswordResetEmail("sean@example.com")).toBe(false);
			expect(tokenRepository.createToken).not.toHaveBeenCalled();
			expect(sendMock).not.toHaveBeenCalled();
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
