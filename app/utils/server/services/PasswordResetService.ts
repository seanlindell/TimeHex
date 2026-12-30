import { logServerError } from "~~/shared/server/errorLog";
import { getAppUrl, getEmailFrom, isEmailConfigured } from "~~/shared/server/emailConfig";
import { Resend } from "resend";
import type { IPasswordResetService, PasswordResetResult } from "./interfaces/IPasswordResetService";
import type { IPasswordResetTokenRepository } from "../repositories/interfaces/IPasswordResetTokenRepository";
import type { IUserRepository } from "../repositories/interfaces/IUserRepository";
import type { IApiKeyRepository } from "../repositories/interfaces/IApiKeyRepository";
import type { IOAuthRepository } from "../repositories/interfaces/IOAuthRepository";
import type { IEmailChangeRequestRepository } from "../repositories/interfaces/IEmailChangeRequestRepository";
import type { IAppleRefreshTokenRepository } from "../repositories/interfaces/IAppleRefreshTokenRepository";
import type { ITransactionManager } from "../interfaces/ITransactionManager";
import type { User as RepositoryUser } from "~~/shared/types/repository/User";
import { normalizeEmail, sameEmail } from "~~/shared/utils/email";

interface PasswordResetServiceDependencies {
  passwordResetTokenRepository: IPasswordResetTokenRepository;
  userRepository: IUserRepository;
  apiKeyRepository: IApiKeyRepository;
  oauthRepository: IOAuthRepository;
  emailChangeRequestRepository: IEmailChangeRequestRepository;
  appleRefreshTokenRepository: IAppleRefreshTokenRepository;
  transactionManager: ITransactionManager;
}

export class PasswordResetService implements IPasswordResetService {

    private passwordResetTokenRepository: IPasswordResetTokenRepository;
    private userRepository: IUserRepository;
    private apiKeyRepository: IApiKeyRepository;
    private oauthRepository: IOAuthRepository;
    private emailChangeRequestRepository: IEmailChangeRequestRepository;
    private appleRefreshTokenRepository: IAppleRefreshTokenRepository;
    private transactionManager: ITransactionManager;

    constructor({
        passwordResetTokenRepository,
        userRepository,
        apiKeyRepository,
        oauthRepository,
        emailChangeRequestRepository,
        appleRefreshTokenRepository,
        transactionManager,
    }: PasswordResetServiceDependencies) {
        this.passwordResetTokenRepository = passwordResetTokenRepository;
        this.userRepository = userRepository;
        this.apiKeyRepository = apiKeyRepository;
        this.oauthRepository = oauthRepository;
        this.emailChangeRequestRepository = emailChangeRequestRepository;
        this.appleRefreshTokenRepository = appleRefreshTokenRepository;
        this.transactionManager = transactionManager;
    }

    /**
     * Resend's constructor throws when no API key is set, so the send reports
     * failure instead of blowing up the caller on an instance without email
     * configured. /api/email/forgotPassword and /api/email/startResetPassword
     * check the same condition (isEmailDeliveryConfigured) to explain it.
     */
    private createResendClient(): Resend | null {
        if (!isEmailConfigured()) {
            console.warn("PasswordResetService: email is not configured (RESEND_API_KEY, APP_URL), no email will be sent");
            return null;
        }

        return new Resend(process.env.RESEND_API_KEY);
    }

    // Unverified accounts are sent a link too (#287, ACC-5). The link goes to
    // the stored address, so only that mailbox can use it, which proves
    // ownership exactly as a verification link does. Refusing them left two
    // dead ends: an owner whose verification mail never arrived could not
    // recover a forgotten password, and someone who signed up first with
    // another person's address locked its owner out for good. Completing the
    // reset verifies the address and ends every session and key, which is
    // what takes such an account back from whoever created it.
    async sendPasswordResetEmail(email: string): Promise<boolean> {
        const resend = this.createResendClient();
        if (resend == null) return false;

        const normalized = normalizeEmail(email);
        if (normalized.length === 0) return false;

        const initial = await this.userRepository.getUserByEmail(normalized);
        if (initial == null) return false;

        return await this.issueAndSendPasswordReset(resend, initial);
    }

    async sendPasswordResetEmailForUser(userId: number): Promise<boolean> {
        const resend = this.createResendClient();
        if (resend == null) return false;

        const initial = await this.userRepository.getUserById(userId);
        if (initial == null) return false;

        return await this.issueAndSendPasswordReset(resend, initial);
    }

    private async issueAndSendPasswordReset(resend: Resend, initial: RepositoryUser): Promise<boolean> {
        const appUrl = getAppUrl();
        const token = crypto.randomUUID();

        // Serialize token creation with concurrent email changes on the same
        // account: re-read the row under the per-account auth-token lock and
        // insert the token inactive before releasing it. Delivery stays outside
        // the transaction; the token is activated only after provider acceptance
        // (and activation fails cleanly if an email change removed the row in
        // the meantime).
        const recipientEmail = await this.transactionManager.run(async () => {
            await this.userRepository.lockUserAuthTokens(initial.id);
            const current = await this.userRepository.getUserById(initial.id);
            if (current == null || !sameEmail(current.email, initial.email)) {
                return null;
            }
            await this.passwordResetTokenRepository.createToken({
                user_id: current.id,
                token: token,
                expires_at: Math.floor(Date.now() / 1000) + 60 * 60 * 1,
                active: false,
            });
            return normalizeEmail(current.email);
        });

        if (recipientEmail == null) return false;

        // A link the user never receives must not become usable: tokens start
        // inactive, are activated only after delivery is accepted, and failed
        // sends remove the inactive row as housekeeping.
        let delivered = false;
        try {
            const response = await resend.emails.send({
                from: getEmailFrom(),
                to: [recipientEmail],
                subject: "TimeHex.net Password Reset",
                html:
                    "<p>Please reset your password by clicking the link below:</p>" +
                    `<p><a href="${appUrl}/resetpassword?token=${token}">Reset Password</a></p>` +
                    "<p>or by pasting the following link into your browser:</p>" +
                    `<p>${appUrl}/resetpassword?token=${token}</p>` +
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

        try {
            return await this.passwordResetTokenRepository.activateByToken(token);
        } catch (error) {
            logServerError("PasswordResetService: activating reset link failed", error);
            return false;
        }
    }

    async completePasswordReset(token: string, hashedPassword: string): Promise<PasswordResetResult> {
        const tokenRecord = await this.passwordResetTokenRepository.getTokenByToken(token);
        if (tokenRecord == null) {
            return {
                Success: false,
                Message: "Invalid password reset token. Please make sure you copied the full link from the email.",
            };
        }

        if (tokenRecord.expires_at <= Math.floor(Date.now() / 1000)) {
            return { Success: false, Message: "Token expired" };
        }

        // One transaction, so a reset either happens completely or not at all:
        // - acquire the per-account auth-token advisory lock first so a
        //   concurrent `sendPasswordResetEmail` cannot insert and activate a
        //   new link after our token DELETE and before `updatePassword` commits;
        // - all reset tokens for the account are locked in id order, then
        //   expiry is checked against the current time after the lock wait,
        //   and all of the account's reset tokens are deleted together;
        // - every other reset link the account was sent dies with it: the
        //   owner has just chosen a password, and a second link sitting in a
        //   mailbox (or with whoever read it) must not replace it.
        // - the reset is what an owner does after a suspected compromise, and
        //   what takes back an account someone else created with their
        //   address (#287): it marks the address verified, raises the session
        //   version, which ends every signed-in browser, and deletes every
        //   API key, device and integration alike. When the address was not
        //   verified before, it also unlinks Google and Apple, which whoever
        //   created the account could have linked. Whoever knew the old
        //   password could have minted a key on the settings page, so a key
        //   kept here would be a way back in.
        // - for the same reason it withdraws a pending email change (#319):
        //   whoever knew the old password could have asked to move the
        //   account to their own address, and the reset link has just proved
        //   the owner holds the current one.
        // Auth-token lock → tokens → user row matches the lock order used by
        // email changes, issuance, verification, and account deletion.
        const reset = await this.transactionManager.run(async () => {
            await this.userRepository.lockUserAuthTokens(tokenRecord.user_id);
            const consumed = await this.passwordResetTokenRepository.consumeTokenForUser(
                tokenRecord.user_id,
                tokenRecord.id,
            );
            if (!consumed) return false;
            await this.emailChangeRequestRepository.deleteRequestsByUserId(tokenRecord.user_id);
            if (await this.userRepository.resetPassword(tokenRecord.user_id, hashedPassword) == null) return false;
            await this.appleRefreshTokenRepository.deleteTokensIfAppleUnlinked(tokenRecord.user_id);
            await this.apiKeyRepository.deleteApiKeysByUserId(tokenRecord.user_id);
            // An app connected over OAuth is a way back in like a key is.
            await this.oauthRepository.deleteAllByUserId(tokenRecord.user_id);
            return true;
        });

        if (!reset) {
            return { Success: false, Message: "This password reset link is no longer valid. Request a new one." };
        }

        // Housekeeping, outside the transaction: other accounts' expired
        // links. Best effort; the reset has committed.
        try {
            await this.passwordResetTokenRepository.deleteExpiredOrById(tokenRecord.id, Math.floor(Date.now() / 1000));
        } catch (error) {
            logServerError("PasswordResetService: expired reset link cleanup failed", error);
        }

        return { Success: true, Message: "Password reset successfully" };
    }
}
