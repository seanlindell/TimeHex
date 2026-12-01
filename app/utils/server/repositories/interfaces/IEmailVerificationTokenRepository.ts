import type { EmailVerificationToken } from "~~/shared/types/repository/EmailVerificationToken";

export interface IEmailVerificationTokenRepository {

    getTokenByToken(token: string): Promise<EmailVerificationToken | null>;

    createToken(token: Omit<EmailVerificationToken, "id">): Promise<boolean>;

    deleteExpiredOrById(tokenId: number, currentTime: number): Promise<boolean>;

    deleteTokensByUserId(userId: number): Promise<boolean>;
    /**
     * Delete one unexpired token, as the act of using it. False when it is
     * gone already (used, expired, or deleted by an email change since it
     * was read), so a caller inside a transaction can refuse in that case.
     */
    consumeToken(tokenId: number, currentTime: number): Promise<boolean>;

    /**
     * Delete the row holding exactly this token value. Used when the email
     * carrying it could not be sent, so no link the user never received is
     * left live.
     */
    deleteByToken(token: string): Promise<boolean>;
}
