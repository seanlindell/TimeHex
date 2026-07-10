import type { EmailVerificationToken } from "~~/shared/types/repository/EmailVerificationToken";

export interface IEmailVerificationTokenRepository {

    getTokenByToken(token: string): Promise<EmailVerificationToken | null>;

    createToken(token: Omit<EmailVerificationToken, "id">): Promise<boolean>;

    deleteExpiredOrById(tokenId: number, currentTime: number): Promise<boolean>;

    deleteTokensByUserId(userId: number): Promise<boolean>;
}
