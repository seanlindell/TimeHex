import { logServerError } from "~~/shared/server/errorLog";
import { Resend } from "resend";
import type { IPasswordResetService, PasswordResetResult } from "./interfaces/IPasswordResetService";
import type { IPasswordResetTokenRepository } from "../repositories/interfaces/IPasswordResetTokenRepository";
import type { IUserRepository } from "../repositories/interfaces/IUserRepository";

interface PasswordResetServiceDependencies {
  passwordResetTokenRepository: IPasswordResetTokenRepository;
  userRepository: IUserRepository;
}

export class PasswordResetService implements IPasswordResetService {

    private passwordResetTokenRepository: IPasswordResetTokenRepository;
    private userRepository: IUserRepository;

    constructor({ passwordResetTokenRepository, userRepository }: PasswordResetServiceDependencies) {
        this.passwordResetTokenRepository = passwordResetTokenRepository;
        this.userRepository = userRepository;
    }

    /**
     * Resend's constructor throws when no API key is set, so the send reports
     * failure instead of blowing up the caller on an instance without email
     * configured. /api/email/forgotPassword and /api/email/startResetPassword
     * check the same condition (isEmailDeliveryConfigured) to explain it.
     */
    private createResendClient(): Resend | null {
        if ((process.env.RESEND_API_KEY ?? "").trim().length === 0) {
            console.warn("PasswordResetService: RESEND_API_KEY is not configured, no email will be sent");
            return null;
        }

        return new Resend(process.env.RESEND_API_KEY);
    }

    private getAppDomain(): string {
        if (process.env.NODE_ENV === "development") {
            return "https://localhost:3000";
        }
        return "https://timehex.net";
    }

    async sendPasswordResetEmail(email: string): Promise<boolean> {
        const resend = this.createResendClient();
        if (resend == null) return false;

        const user = await this.userRepository.getUserByEmail(email);
        if (user == null) return false;
        if (!user.email_verified) return false;

        const appDomain = this.getAppDomain();

        const token = crypto.randomUUID();

        await this.passwordResetTokenRepository.createToken({
            user_id: user.id,
            token: token,
            expires_at: Math.floor(Date.now() / 1000) + 60 * 60 * 1,
        });

        const response = await resend.emails.send({
            from: "TimeHex <timehex@notifications.timehex.net>",
            to: [user.email],
            subject: "TimeHex.net Password Reset",
            html:
                "<p>Please reset your password by clicking the link below:</p>" +
                `<p><a href="${appDomain}/resetpassword?token=${token}">Reset Password</a></p>` +
                "<p>or by pasting the following link into your browser:</p>" +
                `<p>${appDomain}/resetpassword?token=${token}</p>` +
                "<p>This link will expire in 1 hour.</p>",
        });

        if (response.error) {
            logServerError("Could not send password reset email", response.error);
            return false;
        }

        return true;
    }

    async completePasswordReset(token: string, hashedPassword: string): Promise<PasswordResetResult> {
        const tokenRecord = await this.passwordResetTokenRepository.getTokenByToken(token);
        if (tokenRecord == null) {
            return {
                Success: false,
                Message: "Invalid password reset token. Please make sure you copied the full link from the email.",
            };
        }

        if (tokenRecord.expires_at < Math.floor(Date.now() / 1000)) {
            return { Success: false, Message: "Token expired" };
        }

        await this.userRepository.updatePassword(tokenRecord.user_id, hashedPassword);
        await this.passwordResetTokenRepository.deleteExpiredOrById(tokenRecord.id, Math.floor(Date.now() / 1000));

        return { Success: true, Message: "Password reset successfully" };
    }
}
