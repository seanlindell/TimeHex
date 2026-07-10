import type { PasswordResetToken } from "~~/shared/types/repository/PasswordResetToken";

export interface IPasswordResetTokenRepository {

    getTokenByToken(token: string): Promise<PasswordResetToken | null>;

    createToken(token: Omit<PasswordResetToken, "id">): Promise<boolean>;

    deleteExpiredOrById(tokenId: number, currentTime: number): Promise<boolean>;

    deleteTokensByUserId(userId: number): Promise<boolean>;
}
