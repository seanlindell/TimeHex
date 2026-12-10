import { logServerError } from "~~/shared/server/errorLog";
import { Resend } from "resend";
import type { IEmailService, EmailResult } from "./interfaces/IEmailService";
import type { IEmailVerificationTokenRepository } from "../repositories/interfaces/IEmailVerificationTokenRepository";
import type { IAccountDeletionTokenRepository } from "../repositories/interfaces/IAccountDeletionTokenRepository";
import type { IUserRepository } from "../repositories/interfaces/IUserRepository";
import type { ITransactionManager } from "../interfaces/ITransactionManager";
import { normalizeEmail, sameEmail } from "~~/shared/utils/email";

interface EmailServiceDependencies {
  emailVerificationTokenRepository: IEmailVerificationTokenRepository;
  accountDeletionTokenRepository: IAccountDeletionTokenRepository;
  userRepository: IUserRepository;
  transactionManager: ITransactionManager;
}

export class EmailService implements IEmailService {

    private emailVerificationTokenRepository: IEmailVerificationTokenRepository;
    private accountDeletionTokenRepository: IAccountDeletionTokenRepository;
    private userRepository: IUserRepository;
    private transactionManager: ITransactionManager;

    constructor({ emailVerificationTokenRepository, accountDeletionTokenRepository, userRepository, transactionManager }: EmailServiceDependencies) {
        this.emailVerificationTokenRepository = emailVerificationTokenRepository;
        this.accountDeletionTokenRepository = accountDeletionTokenRepository;
        this.userRepository = userRepository;
        this.transactionManager = transactionManager;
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

    /**
     * Sends one email and reports whether the provider accepted it. A refusal
     * or a failed request both count as not sent: the caller then removes the
     * token it stored, so no link the user never received stays usable.
     */
    private async deliver(
        resend: Resend,
        message: Parameters<Resend["emails"]["send"]>[0],
        failureMessage: string,
    ): Promise<boolean> {
        try {
            const response = await resend.emails.send(message);
            if (response.error) {
                logServerError(failureMessage, response.error);
                return false;
            }
            return true;
        } catch (error) {
            logServerError(failureMessage, error);
            return false;
        }
    }

    private async discardUndelivered(remove: () => Promise<boolean>): Promise<void> {
        try {
            await remove();
        } catch (error) {
            logServerError("EmailService: undelivered link cleanup failed", error);
        }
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

        // Serialize insertion with email-change invalidation, confirm the
        // account still holds `email` (normalized-equal, matching SettingsService
        // and `verifyEmailIfCurrent`) so a stale caller never mails the old
        // address after an overlapping email change, and keep the token
        // inactive until the mail provider accepts delivery.
        const recipientEmail = await this.transactionManager.run(async () => {
            await this.userRepository.lockUserAuthTokens(userId);
            const user = await this.userRepository.getUserById(userId);
            if (user == null || !sameEmail(user.email, email)) {
                return null;
            }
            const normalizedRecipient = normalizeEmail(user.email);
            await this.emailVerificationTokenRepository.createToken({
                user_id: userId,
                sent_to: normalizedRecipient,
                token: token,
                expires_at: Math.floor(Date.now() / 1000) + 60 * 60 * 6,
                active: false,
            });
            return normalizedRecipient;
        });

        if (recipientEmail == null) return false;

        const appDomain = this.getAppDomain();

        const delivered = await this.deliver(resend, {
            from: "TimeHex <timehex@notifications.timehex.net>",
            to: [recipientEmail],
            subject: "TimeHex.net Email Verification",
            html:
                "<p>Please verify your email by clicking the link below:</p>" +
                `<p><a href="${appDomain}/verifyemail?token=${token}">Verify Email</a></p>` +
                "<p>or by pasting the following link into your browser:</p>" +
                `<p>${appDomain}/verifyemail?token=${token}</p>` +
                "<p>This link will expire in 6 hours.</p>" +
                "<p>If you did not request this email, please ignore this message.</p>",
        }, "Could not send verification email");

        if (!delivered) {
            await this.discardUndelivered(() => this.emailVerificationTokenRepository.deleteByToken(token));
            return false;
        }

        try {
            return await this.emailVerificationTokenRepository.activateByToken(token);
        } catch (error) {
            logServerError("EmailService: activating verification link failed", error);
            return false;
        }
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

        const now = Math.floor(Date.now() / 1000);
        if (tokenRecord.expires_at < now) {
            return { Success: false, Message: "Token expired" };
        }

        // A token attests to the address it was sent to, never to whatever the
        // account's email is when the link is opened (D18). Both checks happen
        // in the writes themselves, in one transaction:
        // - the token is consumed first, and must still exist: an email change
        //   deletes the links in flight (`SettingsService`), so a change away
        //   and back since the token was read leaves nothing to consume;
        // - the email is marked verified only while it is still the address
        //   the token was sent to (one conditional UPDATE).
        // Tokens before the user row is the order an email change and account
        // deletion lock them in too, so none of the three deadlocks another.
        const outcome = await this.transactionManager.run(async () => {
            if (!(await this.emailVerificationTokenRepository.consumeToken(tokenRecord.id, now))) return "token_gone";
            const matched = await this.userRepository.verifyEmailIfCurrent(tokenRecord.user_id, tokenRecord.sent_to);
            return matched ? "verified" : "email_changed";
        });

        if (outcome === "token_gone") {
            return { Success: false, Message: "This verification link is no longer valid. Send a new one from Settings." };
        }
        if (outcome === "email_changed") {
            return {
                Success: false,
                Message: "This account's email does not match the email the verification token was sent to",
            };
        }

        // Housekeeping, outside the transaction: other expired links. Best
        // effort: the verification has committed, so a failure here must not
        // turn it into an error (the link is used up and could not be retried).
        try {
            await this.emailVerificationTokenRepository.deleteExpiredOrById(tokenRecord.id, now);
        } catch (error) {
            logServerError("EmailService: expired verification link cleanup failed", error);
        }

        return { Success: true, Message: "Email verified" };
    }

    async sendAccountDeletionEmail(userId: number): Promise<boolean> {
        const resend = this.createResendClient();
        if (resend == null) return false;

        const token = crypto.randomUUID();

        // Read the recipient and insert the inactive code under the per-account
        // auth-token lock shared with email changes, so an overlapping email
        // change cannot leave a code sent to the old address live.
        const recipientEmail = await this.transactionManager.run(async () => {
            await this.userRepository.lockUserAuthTokens(userId);
            const user = await this.userRepository.getUserById(userId);
            if (user == null) return null;

            await this.accountDeletionTokenRepository.createToken({
                user_id: userId,
                token: token,
                expires_at: Math.floor(Date.now() / 1000) + 60 * 60 * 1,
                active: false,
            });
            return normalizeEmail(user.email);
        });

        if (recipientEmail == null) return false;

        // The code is pasted back into the settings page rather than followed as
        // a link, so the deletion is confirmed where it was started.
        const delivered = await this.deliver(resend, {
            from: "TimeHex <timehex@notifications.timehex.net>",
            to: [recipientEmail],
            subject: "TimeHex.net Account Deletion Confirmation",
            html:
                "<p>You requested to permanently delete your TimeHex account.</p>" +
                "<p>To confirm, paste the following confirmation code into the delete-account section of the settings page:</p>" +
                `<p><strong>${token}</strong></p>` +
                "<p>This code will expire in 1 hour.</p>" +
                "<p>If you did not request this, please ignore this message — your account will not be deleted.</p>",
        }, "Could not send account deletion email");

        if (!delivered) {
            await this.discardUndelivered(() => this.accountDeletionTokenRepository.deleteByToken(token));
            return false;
        }

        try {
            return await this.accountDeletionTokenRepository.activateByToken(token);
        } catch (error) {
            logServerError("EmailService: activating deletion code failed", error);
            return false;
        }
    }

    async verifyAccountDeletionToken(userId: number, token: string | null): Promise<EmailResult> {
        if (typeof token !== "string" || token.trim().length === 0) {
            return { Success: false, Message: "Token not provided" };
        }

        const tokenRecord = await this.accountDeletionTokenRepository.getTokenByToken(token.trim());
        if (tokenRecord == null || tokenRecord.user_id !== userId) {
            return { Success: false, Message: "Invalid account deletion token" };
        }

        if (tokenRecord.expires_at <= Math.floor(Date.now() / 1000)) {
            return { Success: false, Message: "Token expired" };
        }

        // The token is not consumed here; deleteAccount re-checks it under the
        // deletion transaction's locks before wiping the account.
        return { Success: true, Message: "Token valid" };
    }
}
