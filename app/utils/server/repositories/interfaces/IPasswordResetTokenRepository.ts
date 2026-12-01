import type { PasswordResetToken } from "~~/shared/types/repository/PasswordResetToken";

export interface IPasswordResetTokenRepository {

    getTokenByToken(token: string): Promise<PasswordResetToken | null>;

    createToken(token: Omit<PasswordResetToken, "id">): Promise<boolean>;

    deleteExpiredOrById(tokenId: number, currentTime: number): Promise<boolean>;

    deleteTokensByUserId(userId: number): Promise<boolean>;

    /**
     * Lock every password-reset token belonging to `userId` in ascending primary-key
     * order, verify that `tokenId` is still present and unexpired (`expires_at > currentTime`),
     * and if so delete every reset token for `userId` in the same transaction.
     *
     * Locking all of the account's reset rows in a fixed order before deleting
     * prevents both concurrent replays of the same link and AB-BA deadlocks when
     * two submissions race with different links for the same account.
     */
    consumeTokenForUser(userId: number, tokenId: number, currentTime: number): Promise<boolean>;

    /**
     * Delete the row holding exactly this token value. Used when the email
     * carrying it could not be sent, so no link the user never received is
     * left live.
     */
    deleteByToken(token: string): Promise<boolean>;
}
