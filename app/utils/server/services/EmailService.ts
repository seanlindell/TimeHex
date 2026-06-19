import { Resend } from "resend";
import type { IEmailService, EmailResult } from "./interfaces/IEmailService";
import type { IEmailVerificationTokenRepository } from "../repositories/interfaces/IEmailVerificationTokenRepository";
import type { IUserRepository } from "../repositories/interfaces/IUserRepository";

interface EmailServiceDependencies {
  emailVerificationTokenRepository: IEmailVerificationTokenRepository;
  userRepository: IUserRepository;
}

export class EmailService implements IEmailService {

    private emailVerificationTokenRepository: IEmailVerificationTokenRepository;
    private userRepository: IUserRepository;

    constructor({ emailVerificationTokenRepository, userRepository }: EmailServiceDependencies) {
        this.emailVerificationTokenRepository = emailVerificationTokenRepository;
        this.userRepository = userRepository;
    }

    private getAppDomain(): string {
        if (process.env.NODE_ENV === "development") {
            return "https://localhost:3000";
        }
        return "https://timehex.net";
    }

    async sendVerificationEmail(userId: number, email: string): Promise<boolean> {
        const token = crypto.randomUUID();

        await this.emailVerificationTokenRepository.createToken({
            user_id: userId,
            sent_to: email,
            token: token,
            expires_at: Math.floor(Date.now() / 1000) + 60 * 60 * 6,
        });

        const resend = new Resend(process.env.RESEND_API_KEY);
        const appDomain = this.getAppDomain();

        const response = await resend.emails.send({
            from: "TimeHex <timehex@notifications.timehex.net>",
            to: [email],
            subject: "TimeHex.net Email Verification",
            html:
                "<p>Please verify your email by clicking the link below:</p>" +
                `<p><a href="${appDomain}/verifyemail?token=${token}">Verify Email</a></p>` +
                "<p>or by pasting the following link into your browser:</p>" +
                `<p>${appDomain}/verifyemail?token=${token}</p>` +
                "<p>This link will expire in 6 hours.</p>" +
                "<p>If you did not request this email, please ignore this message.</p>",
        });

        if (response.error) {
            console.log(response.error);
            return false;
        }

        return true;
    }

    async sendPasswordResetEmail(email: string): Promise<boolean> {
        const user = await this.userRepository.getUserByEmail(email);
        if (user == null) return false;
        if (!user.email_verified) return false;

        const resend = new Resend(process.env.RESEND_API_KEY);
        const appDomain = this.getAppDomain();

        const token = crypto.randomUUID();

        await this.emailVerificationTokenRepository.createToken({
            user_id: user.id,
            sent_to: user.email,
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
            console.log(response.error);
            return false;
        }

        return true;
    }

    async completeVerification(token: string | null): Promise<EmailResult> {
        if (!token) {
            return { Success: false, Message: "Token not provided" };
        }

        const tokenRecord = await this.emailVerificationTokenRepository.getTokenByToken(token);
        if (tokenRecord == null) {
            return {
                Success: false,
                Message: "Invalid email verification token. Please make sure you copied the full link from the email.",
            };
        }

        const tokenUser = await this.userRepository.getUserById(tokenRecord.user_id);
        if (tokenUser != null && tokenUser.email !== tokenRecord.sent_to) {
            return {
                Success: false,
                Message: "This account's email does not match the email the verification token was sent to",
            };
        }

        if (tokenRecord.expires_at < Math.floor(Date.now() / 1000)) {
            return { Success: false, Message: "Token expired" };
        }

        await this.userRepository.setEmailVerified(tokenRecord.user_id, true);
        await this.emailVerificationTokenRepository.deleteExpiredOrById(tokenRecord.id, Math.floor(Date.now() / 1000));

        return { Success: true, Message: "Email verified" };
    }

    async completePasswordReset(token: string, hashedPassword: string): Promise<EmailResult> {
        const tokenRecord = await this.emailVerificationTokenRepository.getTokenByToken(token);
        if (tokenRecord == null) {
            return {
                Success: false,
                Message: "Invalid email verification token. Please make sure you copied the full link from the email.",
            };
        }

        if (tokenRecord.expires_at < Math.floor(Date.now() / 1000)) {
            return { Success: false, Message: "Token expired" };
        }

        await this.userRepository.updatePassword(tokenRecord.user_id, hashedPassword);
        await this.emailVerificationTokenRepository.deleteExpiredOrById(tokenRecord.id, Math.floor(Date.now() / 1000));

        return { Success: true, Message: "Password reset successfully" };
    }
}
