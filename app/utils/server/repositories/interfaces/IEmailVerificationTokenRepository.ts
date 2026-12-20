import type { EmailVerificationToken } from "~~/shared/types/repository/EmailVerificationToken";

export interface IEmailVerificationTokenRepository {

    getTokenByToken(token: string): Promise<EmailVerificationToken | null>;

    createToken(token: Omit<EmailVerificationToken, "id">): Promise<boolean>;

    /** Sweep expired verification tokens (used or unused). */
    deleteExpired(currentTime: number): Promise<boolean>;

    deleteTokensByUserId(userId: number): Promise<boolean>;
    /**
     * Mark one unexpired, unused token as used, as the act of redeeming it.
     * False when it is gone already (used, expired, or deleted by an email
     * change since it was read), so a caller inside a transaction can refuse
     * or detect reuse cleanly.
     */
    consumeToken(tokenId: number, currentTime: number): Promise<boolean>;

    /**
     * Activate a previously inserted inactive token once the mail provider has
     * accepted delivery. Returns false when the row was already removed (for
     * example by a concurrent email change).
     */
    activateByToken(token: string): Promise<boolean>;

    /**
     * Delete the row holding exactly this token value. Used for housekeeping
     * when the email carrying an inactive token could not be sent.
     */
    deleteByToken(token: string): Promise<boolean>;
}
