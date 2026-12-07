import type { PasswordResetToken } from "~~/shared/types/repository/PasswordResetToken";

export interface IPasswordResetTokenRepository {

    getTokenByToken(token: string): Promise<PasswordResetToken | null>;

    createToken(token: Omit<PasswordResetToken, "id">): Promise<boolean>;

    deleteExpiredOrById(tokenId: number, currentTime: number): Promise<boolean>;

    deleteTokensByUserId(userId: number): Promise<boolean>;

    /**
     * Lock every password-reset token belonging to `userId` in ascending primary-key
     * order, evaluate the current time after acquiring the locks, verify that
     * `tokenId` is still present, active, and unexpired, and if so delete every
     * reset token for `userId` in the same transaction.
     *
     * Locking all of the account's reset rows in a fixed order before deleting
     * prevents both concurrent replays of the same link and AB-BA deadlocks when
     * two submissions race with different links for the same account.
     */
    consumeTokenForUser(userId: number, tokenId: number): Promise<boolean>;

    /**
     * Activate a previously inserted inactive token once the mail provider has
     * accepted delivery. Returns false when the row was already removed (for
     * example by a concurrent email change or password reset).
     */
    activateByToken(token: string): Promise<boolean>;

    /**
     * Delete the row holding exactly this token value. Used for housekeeping
     * when the email carrying an inactive token could not be sent.
     */
    deleteByToken(token: string): Promise<boolean>;
}
