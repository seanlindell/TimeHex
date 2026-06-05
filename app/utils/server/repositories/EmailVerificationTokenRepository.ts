import { eq, or, lte } from "drizzle-orm";
import { db } from "~~/shared/db";
import { emailVerificationTokens } from "~~/shared/db/schema";
import type { IEmailVerificationTokenRepository } from "./interfaces/IEmailVerificationTokenRepository";
import type { EmailVerificationToken } from "~~/shared/types/repository/EmailVerificationToken";

export class EmailVerificationTokenRepository implements IEmailVerificationTokenRepository {

    async getTokenByToken(token: string): Promise<EmailVerificationToken | null> {
        const result = await db
            .select()
            .from(emailVerificationTokens)
            .where(eq(emailVerificationTokens.token, token));

        return result.length > 0 ? result[0]! : null;
    }

    async createToken(token: Omit<EmailVerificationToken, "id">): Promise<boolean> {
        await db
            .insert(emailVerificationTokens)
            .values(token);

        return true;
    }

    async deleteExpiredOrById(tokenId: number, currentTime: number): Promise<boolean> {
        await db
            .delete(emailVerificationTokens)
            .where(
                or(
                    lte(emailVerificationTokens.expires_at, currentTime),
                    eq(emailVerificationTokens.id, tokenId),
                ),
            );

        return true;
    }
}
