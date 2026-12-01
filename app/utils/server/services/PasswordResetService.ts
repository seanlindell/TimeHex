import { logServerError } from "~~/shared/server/errorLog";
import { Resend } from "resend";
import type { IPasswordResetService, PasswordResetResult } from "./interfaces/IPasswordResetService";
import type { IPasswordResetTokenRepository } from "../repositories/interfaces/IPasswordResetTokenRepository";
import type { IUserRepository } from "../repositories/interfaces/IUserRepository";
import type { ITransactionManager } from "../interfaces/ITransactionManager";

interface PasswordResetServiceDependencies {
  passwordResetTokenRepository: IPasswordResetTokenRepository;
  userRepository: IUserRepository;
  transactionManager: ITransactionManager;
}

export class PasswordResetService implements IPasswordResetService {

    private passwordResetTokenRepository: IPasswordResetTokenRepository;
    private userRepository: IUserRepository;
    private transactionManager: ITransactionManager;

    constructor({ passwordResetTokenRepository, userRepository, transactionManager }: PasswordResetServiceDependencies) {
        this.passwordResetTokenRepository = passwordResetTokenRepository;
        this.userRepository = userRepository;
        this.transactionManager = transactionManager;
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

        // A link the user never receives must not stay usable: when the
        // provider refuses or the request fails, the row is removed again.
        let delivered = false;
        try {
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
            } else {
                delivered = true;
            }
        } catch (error) {
            logServerError("Could not send password reset email", error);
        }

        if (!delivered) {
            try {
                await this.passwordResetTokenRepository.deleteByToken(token);
            } catch (error) {
                logServerError("PasswordResetService: undelivered reset link cleanup failed", error);
            }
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

        const now = Math.floor(Date.now() / 1000);
        if (tokenRecord.expires_at <= now) {
            return { Success: false, Message: "Token expired" };
        }

        // One transaction, so a reset either happens completely or not at all:
        // - all reset tokens for the account are locked in id order and deleted
        //   only while this token is still present and unexpired, so concurrent
        //   submissions (using the same link or two different links for the
        //   same account) serialize without deadlocking and only one succeeds;
        // - every other reset link the account was sent dies with it: the
        //   owner has just chosen a password, and a second link sitting in a
        //   mailbox (or with whoever read it) must not replace it.
        // Tokens before the user row, the order an email change, verification
        // and account deletion take them in.
        const reset = await this.transactionManager.run(async () => {
            const consumed = await this.passwordResetTokenRepository.consumeTokenForUser(
                tokenRecord.user_id,
                tokenRecord.id,
                now,
            );
            if (!consumed) return false;
            await this.userRepository.updatePassword(tokenRecord.user_id, hashedPassword);
            return true;
        });

        if (!reset) {
            return { Success: false, Message: "This password reset link is no longer valid. Request a new one." };
        }

        // Housekeeping, outside the transaction: other accounts' expired
        // links. Best effort; the reset has committed.
        try {
            await this.passwordResetTokenRepository.deleteExpiredOrById(tokenRecord.id, now);
        } catch (error) {
            logServerError("PasswordResetService: expired reset link cleanup failed", error);
        }

        return { Success: true, Message: "Password reset successfully" };
    }
}
