import { Resend } from "resend";
import type { IEmailService, EmailResult } from "./interfaces/IEmailService";
import type { IEmailVerificationTokenRepository } from "../repositories/interfaces/IEmailVerificationTokenRepository";
import type { IAccountDeletionTokenRepository } from "../repositories/interfaces/IAccountDeletionTokenRepository";
import type { IUserRepository } from "../repositories/interfaces/IUserRepository";

interface EmailServiceDependencies {
  emailVerificationTokenRepository: IEmailVerificationTokenRepository;
  accountDeletionTokenRepository: IAccountDeletionTokenRepository;
  userRepository: IUserRepository;
}

export class EmailService implements IEmailService {

    private emailVerificationTokenRepository: IEmailVerificationTokenRepository;
    private accountDeletionTokenRepository: IAccountDeletionTokenRepository;
    private userRepository: IUserRepository;

    constructor({ emailVerificationTokenRepository, accountDeletionTokenRepository, userRepository }: EmailServiceDependencies) {
        this.emailVerificationTokenRepository = emailVerificationTokenRepository;
        this.accountDeletionTokenRepository = accountDeletionTokenRepository;
        this.userRepository = userRepository;
    }

    /**
     * Resend's constructor throws when no API key is set, so every send goes
     * through this: on an instance without email configured the send reports
     * failure instead of blowing up the caller. Endpoints check the same
     * condition (isEmailDeliveryConfigured) to explain it to the user.
     */
    private createResendClient(): Resend | null {
        if ((process.env.RESEND_API_KEY ?? "").trim().length === 0) {
            console.warn("EmailService: RESEND_API_KEY is not configured, no email will be sent");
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

    async sendVerificationEmail(userId: number, email: string): Promise<boolean> {
        // Checked before the token row is written so an unconfigured instance
        // doesn't accumulate tokens that can never be delivered.
        const resend = this.createResendClient();
        if (resend == null) return false;

        const token = crypto.randomUUID();

        await this.emailVerificationTokenRepository.createToken({
            user_id: userId,
            sent_to: email,
            token: token,
            expires_at: Math.floor(Date.now() / 1000) + 60 * 60 * 6,
        });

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

        // Only now has the user been given something to act on, so only now may
        // the stale-account sweep start counting against them. A send that
        // failed above leaves the account unstamped and therefore un-purgeable,
        // and so does one that went to an address the account no longer has.
        //
        // Nothing stamped means the message is no use to anyone: the address
        // changed under us, the account verified meanwhile, or the sweep took
        // it while Resend was being called — an account that was already past
        // its window, which a resend racing the sweep does not rescue. Report
        // that as a failed send so the user retries against reality rather
        // than trusting a link that leads nowhere. Deliberately not a
        // transaction: that would hold a row lock across an outbound HTTP call.
        return await this.userRepository.markVerificationEmailSent(userId, email);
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

        // The account can vanish between the reads above and this write: the
        // stale-account sweep takes one whose window closed before the click
        // landed. Nothing to verify then, and "Email verified" would be a lie.
        const verified = await this.userRepository.setEmailVerified(tokenRecord.user_id, true);
        if (!verified) {
            return { Success: false, Message: "This account no longer exists" };
        }

        await this.emailVerificationTokenRepository.deleteExpiredOrById(tokenRecord.id, Math.floor(Date.now() / 1000));

        return { Success: true, Message: "Email verified" };
    }

    async sendAccountDeletionEmail(userId: number): Promise<boolean> {
        const resend = this.createResendClient();
        if (resend == null) return false;

        const user = await this.userRepository.getUserById(userId);
        if (user == null) return false;

        const token = crypto.randomUUID();

        await this.accountDeletionTokenRepository.createToken({
            user_id: userId,
            token: token,
            expires_at: Math.floor(Date.now() / 1000) + 60 * 60 * 1,
        });

        // The code is pasted back into the settings page rather than followed as
        // a link, so the deletion is confirmed where it was started.
        const response = await resend.emails.send({
            from: "TimeHex <timehex@notifications.timehex.net>",
            to: [user.email],
            subject: "TimeHex.net Account Deletion Confirmation",
            html:
                "<p>You requested to permanently delete your TimeHex account.</p>" +
                "<p>To confirm, paste the following confirmation code into the delete-account section of the settings page:</p>" +
                `<p><strong>${token}</strong></p>` +
                "<p>This code will expire in 1 hour.</p>" +
                "<p>If you did not request this, please ignore this message — your account will not be deleted.</p>",
        });

        if (response.error) {
            console.log(response.error);
            return false;
        }

        return true;
    }

    async verifyAccountDeletionToken(userId: number, token: string | null): Promise<EmailResult> {
        if (!token) {
            return { Success: false, Message: "Token not provided" };
        }

        const tokenRecord = await this.accountDeletionTokenRepository.getTokenByToken(token.trim());
        if (tokenRecord == null || tokenRecord.user_id !== userId) {
            return { Success: false, Message: "Invalid account deletion token" };
        }

        if (tokenRecord.expires_at < Math.floor(Date.now() / 1000)) {
            return { Success: false, Message: "Token expired" };
        }

        // The token is not consumed here; deleteAccount removes every token row
        // the user owns as part of the wipe.
        return { Success: true, Message: "Token valid" };
    }
}
