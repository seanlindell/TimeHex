import { logServerError } from "~~/shared/server/errorLog";
import { Resend } from "resend";
import type { IEmailService, EmailResult } from "./interfaces/IEmailService";
import type { PendingEmailChange } from "./interfaces/ISettingsService";
import type { IEmailVerificationTokenRepository } from "../repositories/interfaces/IEmailVerificationTokenRepository";
import type { IAccountDeletionTokenRepository } from "../repositories/interfaces/IAccountDeletionTokenRepository";
import type { IPasswordResetTokenRepository } from "../repositories/interfaces/IPasswordResetTokenRepository";
import type { IEmailChangeRequestRepository } from "../repositories/interfaces/IEmailChangeRequestRepository";
import type { IUserRepository } from "../repositories/interfaces/IUserRepository";
import type { ITransactionManager } from "../interfaces/ITransactionManager";
import { emailError, normalizeEmail, sameEmail } from "~~/shared/utils/email";
import { EMAIL_CHANGE_LIFETIME_TEXT } from "~~/shared/utils/emailChange";

interface EmailServiceDependencies {
  emailVerificationTokenRepository: IEmailVerificationTokenRepository;
  accountDeletionTokenRepository: IAccountDeletionTokenRepository;
  passwordResetTokenRepository: IPasswordResetTokenRepository;
  emailChangeRequestRepository: IEmailChangeRequestRepository;
  userRepository: IUserRepository;
  transactionManager: ITransactionManager;
}

/**
 * Thrown inside the confirmation transaction to roll back the links it has
 * already deleted when the change turns out not to be possible.
 */
class EmailChangeRefusedError extends Error {
    constructor(readonly outcome: "email_changed" | "email_taken") {
        super(outcome);
    }
}

/** Escape text for an HTML email body: addresses are user input. */
function escapeHtml(value: string): string {
    return value
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

export class EmailService implements IEmailService {

    private emailVerificationTokenRepository: IEmailVerificationTokenRepository;
    private accountDeletionTokenRepository: IAccountDeletionTokenRepository;
    private passwordResetTokenRepository: IPasswordResetTokenRepository;
    private emailChangeRequestRepository: IEmailChangeRequestRepository;
    private userRepository: IUserRepository;
    private transactionManager: ITransactionManager;

    constructor({
        emailVerificationTokenRepository,
        accountDeletionTokenRepository,
        passwordResetTokenRepository,
        emailChangeRequestRepository,
        userRepository,
        transactionManager,
    }: EmailServiceDependencies) {
        this.emailVerificationTokenRepository = emailVerificationTokenRepository;
        this.accountDeletionTokenRepository = accountDeletionTokenRepository;
        this.passwordResetTokenRepository = passwordResetTokenRepository;
        this.emailChangeRequestRepository = emailChangeRequestRepository;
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

        // Reopening a link that already verified this account's current email
        // (mail scanner, double-click, tab reload) should confirm that rather
        // than telling the user they copied the link wrong (ACC-10).
        if (tokenRecord.used_at != null) {
            const account = await this.userRepository.getUserById(tokenRecord.user_id);
            if (account != null && account.email_verified && sameEmail(account.email, tokenRecord.sent_to)) {
                return { Success: true, Message: "This email is already verified" };
            }
            return { Success: false, Message: "This verification link is no longer valid. Send a new one from Settings." };
        }

        const now = Math.floor(Date.now() / 1000);
        if (tokenRecord.expires_at < now) {
            return { Success: false, Message: "Token expired" };
        }

        // A token attests to the address it was sent to, never to whatever the
        // account's email is when the link is opened (D18). Both checks happen
        // in the writes themselves, in one transaction:
        // - the token is marked used first, and must still exist and be unused:
        //   an email change deletes the links in flight (`SettingsService`), so
        //   a change away and back since the token was read leaves nothing to
        //   consume;
        // - the email is marked verified only while it is still the address
        //   the token was sent to (one conditional UPDATE).
        // Tokens before the user row is the order an email change and account
        // deletion lock them in too, so none of the three deadlocks another.
        const outcome = await this.transactionManager.run(async () => {
            if (!(await this.emailVerificationTokenRepository.consumeToken(tokenRecord.id, now))) return "token_gone";
            const matched = await this.userRepository.verifyEmailIfCurrent(tokenRecord.user_id, tokenRecord.sent_to);
            if (!matched) {
                // Remove the mismatched token so it is never treated as having verified the account.
                await this.emailVerificationTokenRepository.deleteByToken(token);
                return "email_changed";
            }
            return "verified";
        });

        if (outcome === "token_gone") {
            const latest = await this.emailVerificationTokenRepository.getTokenByToken(token);
            if (latest?.used_at != null) {
                const account = await this.userRepository.getUserById(latest.user_id);
                if (account != null && account.email_verified && sameEmail(account.email, latest.sent_to)) {
                    return { Success: true, Message: "This email is already verified" };
                }
            }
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
            await this.emailVerificationTokenRepository.deleteExpired(now);
        } catch (error) {
            logServerError("EmailService: expired verification link cleanup failed", error);
        }

        return { Success: true, Message: "Email verified" };
    }

    async sendEmailChangeConfirmation(change: PendingEmailChange): Promise<boolean> {
        const resend = this.createResendClient();
        if (resend == null) {
            await this.discardEmailChange(change.Token);
            return false;
        }

        const appDomain = this.getAppDomain();
        const newEmail = escapeHtml(change.NewEmail);
        const oldEmail = escapeHtml(change.OldEmail);
        const confirmUrl = `${appDomain}/confirmemailchange?token=${change.Token}`;

        const delivered = await this.deliver(resend, {
            from: "TimeHex <timehex@notifications.timehex.net>",
            to: [change.NewEmail],
            subject: "Confirm your new TimeHex email address",
            html:
                `<p>Someone asked to change the email address of a TimeHex account to ${newEmail}.</p>` +
                "<p>To confirm that this address is yours and make the change, click the link below:</p>" +
                `<p><a href="${confirmUrl}">Confirm New Email</a></p>` +
                "<p>or paste the following link into your browser:</p>" +
                `<p>${confirmUrl}</p>` +
                `<p>This link will expire in ${EMAIL_CHANGE_LIFETIME_TEXT}. Until it is followed, the account keeps its current address.</p>` +
                "<p>If you did not ask for this, ignore this message and nothing will change.</p>",
        }, "Could not send email-change confirmation");

        if (!delivered) {
            await this.discardEmailChange(change.Token);
            return false;
        }

        let activated: boolean;
        try {
            activated = await this.emailChangeRequestRepository.activateByToken(change.Token);
        } catch (error) {
            logServerError("EmailService: activating email-change link failed", error);
            return false;
        }
        // Replaced or cancelled while the mail was going out: the link just
        // sent leads nowhere, so there is nothing to tell the old address.
        if (!activated) return false;

        // The notice to the address being replaced, so its owner learns of a
        // change they did not make while it can still be stopped. Best effort:
        // the address may be the very mailbox the owner is leaving, and a
        // failure here must not undo the request the owner just made. A legacy
        // address that is not a valid one is not written to.
        if (emailError(change.OldEmail) == null) {
            const cancelUrl = `${appDomain}/cancelemailchange?token=${change.CancelToken}`;
            await this.deliver(resend, {
                from: "TimeHex <timehex@notifications.timehex.net>",
                to: [change.OldEmail],
                subject: "Your TimeHex email address is being changed",
                html:
                    `<p>Someone asked to change the email address of your TimeHex account from ${oldEmail} to ${newEmail}.</p>` +
                    `<p>The change happens only if ${newEmail} confirms it within ${EMAIL_CHANGE_LIFETIME_TEXT}. Until then your account keeps this address.</p>` +
                    "<p>If you made this request, there is nothing to do.</p>" +
                    "<p>If you did not, cancel it with the link below. Cancelling also signs out every browser signed in to your account; then sign in again and change your password.</p>" +
                    `<p><a href="${cancelUrl}">Cancel Email Change</a></p>` +
                    "<p>or paste the following link into your browser:</p>" +
                    `<p>${cancelUrl}</p>`,
            }, "Could not send email-change notice");
        }

        return true;
    }

    async discardEmailChange(token: string): Promise<void> {
        await this.discardUndelivered(() => this.emailChangeRequestRepository.deleteByToken(token));
    }

    async confirmEmailChange(token: string | null): Promise<EmailResult> {
        if (!token) {
            return { Success: false, Message: "Token not provided" };
        }

        const request = await this.emailChangeRequestRepository.getRequestByToken(token);
        if (request == null) {
            return {
                Success: false,
                Message: "This confirmation link is not valid. It may have been replaced by a newer request or cancelled. Make sure you copied the full link from the email.",
            };
        }

        const now = Math.floor(Date.now() / 1000);
        if (request.expires_at <= now) {
            return { Success: false, Message: "This confirmation link has expired. Ask for the change again from Settings." };
        }

        // One transaction, under the account's auth-token lock and in its
        // order (lock → token tables → user row):
        // - the request is consumed first, and must still be there: a newer
        //   request, a cancel or a password reset since it was read deletes it;
        // - the account must still have the address the change was asked
        //   from, and no other account may have taken the new one;
        // - every link the old address was sent dies with it (verification,
        //   password reset, account deletion), as an immediate change used to
        //   kill them;
        // - the new address is stored verified: following this link proved
        //   the mailbox, as a verification link would.
        // Sessions are left alone: the change was asked for by a session that
        // proved the password or a recent sign-in, and confirmed by the new
        // mailbox. A cookie keeps the address it was sealed with, which only
        // labels it; every page reads the address from the account.
        let outcome: "confirmed" | "gone" | "email_changed" | "email_taken";
        try {
            outcome = await this.transactionManager.run(async () => {
                await this.userRepository.lockUserAuthTokens(request.user_id);
                if (!(await this.emailChangeRequestRepository.consumeRequest(request.id, now))) return "gone";
                // Every token table before the user row, the order
                // verification takes them in (it consumes its link, then
                // updates the user), so the two cannot deadlock. A refusal
                // below rolls these deletions back.
                await this.emailVerificationTokenRepository.deleteTokensByUserId(request.user_id);
                await this.passwordResetTokenRepository.deleteTokensByUserId(request.user_id);
                await this.accountDeletionTokenRepository.deleteTokensByUserId(request.user_id);

                const account = await this.userRepository.getUserByIdForUpdate(request.user_id);
                if (account == null) return "gone";
                if (!sameEmail(account.email, request.old_email)) throw new EmailChangeRefusedError("email_changed");
                if ((await this.userRepository.getOtherUserByEmail(request.new_email, request.user_id)).length > 0) {
                    throw new EmailChangeRefusedError("email_taken");
                }
                const written = await this.userRepository.updateUserProfile(request.user_id, {
                    email: request.new_email,
                    email_verified: true,
                });
                if (written === "email_taken") throw new EmailChangeRefusedError("email_taken");
                return "confirmed";
            });
        } catch (error) {
            if (!(error instanceof EmailChangeRefusedError)) throw error;
            outcome = error.outcome;
        }

        if (outcome === "gone") {
            return { Success: false, Message: "This confirmation link is no longer valid. Ask for the change again from Settings." };
        }
        if (outcome === "email_changed") {
            return { Success: false, Message: "This account's email changed since the link was sent. Ask for the change again from Settings." };
        }
        if (outcome === "email_taken") {
            return { Success: false, Message: "Another account uses this email address now, so the change cannot be made." };
        }

        // Housekeeping, outside the transaction: other accounts' expired
        // requests. Best effort; the change has committed.
        try {
            await this.emailChangeRequestRepository.deleteExpired(now);
        } catch (error) {
            logServerError("EmailService: expired email-change cleanup failed", error);
        }

        return { Success: true, Message: "Email changed" };
    }

    async cancelEmailChangeByLink(cancelToken: string | null): Promise<EmailResult> {
        if (!cancelToken) {
            return { Success: false, Message: "Token not provided" };
        }

        // The cancel link is the owner of the old address saying "this was not
        // me", so whoever asked for the change, perhaps with a session left
        // open, is signed out with it: the session version rises, which ends
        // every browser session (#287). API keys are left alone, so the
        // owner's devices keep working; the notice tells them to change their
        // password, and a reset is what deletes keys. An expired request is
        // still cancelled and still ends the sessions: whoever asked for it
        // may still be signed in. The account must still have the address the
        // notice was sent to, or a link to a mailbox the account has since
        // left could sign its new owner out.
        const outcome = await this.transactionManager.run(async () => {
            const request = await this.emailChangeRequestRepository.getRequestByCancelToken(cancelToken);
            if (request == null) return "gone" as const;
            await this.userRepository.lockUserAuthTokens(request.user_id);
            const userId = await this.emailChangeRequestRepository.deleteByCancelToken(cancelToken);
            if (userId == null) return "gone" as const;
            const account = await this.userRepository.getUserByIdForUpdate(userId);
            if (account == null || !sameEmail(account.email, request.old_email)) return "gone" as const;
            await this.userRepository.endSessions(userId);
            return "cancelled" as const;
        });

        if (outcome === "gone") {
            return {
                Success: false,
                Message: "There is no pending email change for this link: it was already confirmed, cancelled or replaced.",
            };
        }
        return { Success: true, Message: "Email change cancelled" };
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
