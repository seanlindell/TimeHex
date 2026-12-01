import { and, eq, gt, or, lte } from "drizzle-orm";
import { getDb } from "~~/shared/db";
import { passwordResetTokens } from "~~/shared/db/schema";
import type { IPasswordResetTokenRepository } from "./interfaces/IPasswordResetTokenRepository";
import type { PasswordResetToken } from "~~/shared/types/repository/PasswordResetToken";

export class PasswordResetTokenRepository implements IPasswordResetTokenRepository {

    async getTokenByToken(token: string): Promise<PasswordResetToken | null> {
        const result = await getDb()
            .select()
            .from(passwordResetTokens)
            .where(eq(passwordResetTokens.token, token));

        return result.length > 0 ? result[0]! : null;
    }

    async createToken(token: Omit<PasswordResetToken, "id">): Promise<boolean> {
        await getDb()
            .insert(passwordResetTokens)
            .values(token);

        return true;
    }

    async deleteExpiredOrById(tokenId: number, currentTime: number): Promise<boolean> {
        await getDb()
            .delete(passwordResetTokens)
            .where(
                or(
                    lte(passwordResetTokens.expires_at, currentTime),
                    eq(passwordResetTokens.id, tokenId),
                ),
            );

        return true;
    }

    async deleteTokensByUserId(userId: number): Promise<boolean> {
        await getDb()
            .delete(passwordResetTokens)
            .where(eq(passwordResetTokens.user_id, userId));

        return true;
    }

    async consumeToken(tokenId: number, currentTime: number): Promise<number | null> {
        const deleted = await getDb()
            .delete(passwordResetTokens)
            .where(and(eq(passwordResetTokens.id, tokenId), gt(passwordResetTokens.expires_at, currentTime)))
            .returning({ userId: passwordResetTokens.user_id });

        return deleted[0]?.userId ?? null;
    }

    async deleteByToken(token: string): Promise<boolean> {
        await getDb()
            .delete(passwordResetTokens)
            .where(eq(passwordResetTokens.token, token));

        return true;
    }
}
