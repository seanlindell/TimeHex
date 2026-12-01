import type { PasswordResetToken } from "~~/shared/types/repository/PasswordResetToken";

export interface IPasswordResetTokenRepository {

    getTokenByToken(token: string): Promise<PasswordResetToken | null>;

    createToken(token: Omit<PasswordResetToken, "id">): Promise<boolean>;

    deleteExpiredOrById(tokenId: number, currentTime: number): Promise<boolean>;

    deleteTokensByUserId(userId: number): Promise<boolean>;

    /**
     * Delete one unexpired token, as the act of using it, and return the
     * account it belonged to. Null when it is gone already (used by a
     * concurrent submission, expired, or voided since it was read), so a
     * caller inside a transaction refuses in that case. A conditional
     * DELETE: of two submissions racing on one token, exactly one gets a row.
     */
    consumeToken(tokenId: number, currentTime: number): Promise<number | null>;

    /**
     * Delete the row holding exactly this token value. Used when the email
     * carrying it could not be sent, so no link the user never received is
     * left live.
     */
    deleteByToken(token: string): Promise<boolean>;
}
