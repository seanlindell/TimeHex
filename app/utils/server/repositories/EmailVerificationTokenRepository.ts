import { and, eq, gt, or, lte } from "drizzle-orm";
import { getDb } from "~~/shared/db";
import { emailVerificationTokens } from "~~/shared/db/schema";
import type { IEmailVerificationTokenRepository } from "./interfaces/IEmailVerificationTokenRepository";
import type { EmailVerificationToken } from "~~/shared/types/repository/EmailVerificationToken";

export class EmailVerificationTokenRepository implements IEmailVerificationTokenRepository {

    async getTokenByToken(token: string): Promise<EmailVerificationToken | null> {
        const result = await getDb()
            .select()
            .from(emailVerificationTokens)
            .where(eq(emailVerificationTokens.token, token));

        return result.length > 0 ? result[0]! : null;
    }

    async createToken(token: Omit<EmailVerificationToken, "id">): Promise<boolean> {
        await getDb()
            .insert(emailVerificationTokens)
            .values(token);

        return true;
    }

    async deleteExpiredOrById(tokenId: number, currentTime: number): Promise<boolean> {
        await getDb()
            .delete(emailVerificationTokens)
            .where(
                or(
                    lte(emailVerificationTokens.expires_at, currentTime),
                    eq(emailVerificationTokens.id, tokenId),
                ),
            );

        return true;
    }

    async consumeToken(tokenId: number, currentTime: number): Promise<boolean> {
        const deleted = await getDb()
            .delete(emailVerificationTokens)
            .where(and(eq(emailVerificationTokens.id, tokenId), gt(emailVerificationTokens.expires_at, currentTime)))
            .returning({ id: emailVerificationTokens.id });

        return deleted.length > 0;
    }

    async deleteTokensByUserId(userId: number): Promise<boolean> {
        await getDb()
            .delete(emailVerificationTokens)
            .where(eq(emailVerificationTokens.user_id, userId));

        return true;
    }

    async deleteByToken(token: string): Promise<boolean> {
        await getDb()
            .delete(emailVerificationTokens)
            .where(eq(emailVerificationTokens.token, token));

        return true;
    }
}
