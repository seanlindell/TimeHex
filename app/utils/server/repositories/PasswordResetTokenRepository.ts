import { asc, eq, or, lte } from "drizzle-orm";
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
        // Lock in primary-key order before deleting so concurrent reset
        // completion and email-change / account-deletion invalidations always
        // acquire row locks in the same order.
        await getDb()
            .select({ id: passwordResetTokens.id })
            .from(passwordResetTokens)
            .where(eq(passwordResetTokens.user_id, userId))
            .orderBy(asc(passwordResetTokens.id))
            .for("update");

        await getDb()
            .delete(passwordResetTokens)
            .where(eq(passwordResetTokens.user_id, userId));

        return true;
    }

    async consumeTokenForUser(userId: number, tokenId: number, currentTime: number): Promise<boolean> {
        const locked = await getDb()
            .select({
                id: passwordResetTokens.id,
                expires_at: passwordResetTokens.expires_at,
            })
            .from(passwordResetTokens)
            .where(eq(passwordResetTokens.user_id, userId))
            .orderBy(asc(passwordResetTokens.id))
            .for("update");

        const target = locked.find((row) => row.id === tokenId);
        if (target == null || target.expires_at <= currentTime) {
            return false;
        }

        await getDb()
            .delete(passwordResetTokens)
            .where(eq(passwordResetTokens.user_id, userId));

        return true;
    }

    async deleteByToken(token: string): Promise<boolean> {
        await getDb()
            .delete(passwordResetTokens)
            .where(eq(passwordResetTokens.token, token));

        return true;
    }
}
