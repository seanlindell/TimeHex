import { and, asc, eq, sql } from "drizzle-orm";
import { getDb } from "~~/shared/db";
import { hashOneTimeToken } from "./oneTimeToken";
import { passwordResetTokens } from "~~/shared/db/schema";
import type { IPasswordResetTokenRepository } from "./interfaces/IPasswordResetTokenRepository";
import type { PasswordResetToken } from "~~/shared/types/repository/PasswordResetToken";

export class PasswordResetTokenRepository implements IPasswordResetTokenRepository {

    async getTokenByToken(token: string): Promise<PasswordResetToken | null> {
        const result = await getDb()
            .select()
            .from(passwordResetTokens)
            .where(and(eq(passwordResetTokens.token, hashOneTimeToken(token)), eq(passwordResetTokens.active, true)));

        return result.length > 0 ? result[0]! : null;
    }

    async createToken(token: Omit<PasswordResetToken, "id">): Promise<boolean> {
        await getDb()
            .insert(passwordResetTokens)
            .values({ ...token, token: hashOneTimeToken(token.token) });

        return true;
    }

    async deleteExpiredOrById(tokenId: number, currentTime: number): Promise<boolean> {
        // Sweep expired rows in a bounded, id-ordered batch using SKIP LOCKED
        // so background housekeeping never blocks on or deadlocks with a
        // foreground reset, email change, or account deletion.
        await getDb().execute(sql`
            DELETE FROM password_reset_tokens
            WHERE id IN (
                SELECT id FROM password_reset_tokens
                WHERE expires_at <= ${currentTime} OR id = ${tokenId}
                ORDER BY id ASC
                LIMIT 100
                FOR UPDATE SKIP LOCKED
            )
        `);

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

    async consumeTokenForUser(userId: number, tokenId: number): Promise<boolean> {
        const locked = await getDb()
            .select({
                id: passwordResetTokens.id,
                expires_at: passwordResetTokens.expires_at,
                active: passwordResetTokens.active,
            })
            .from(passwordResetTokens)
            .where(eq(passwordResetTokens.user_id, userId))
            .orderBy(asc(passwordResetTokens.id))
            .for("update");

        // Evaluate current time after acquiring the locks so a reset that
        // waited on a lock across its deadline cannot consume an expired link.
        const now = Math.floor(Date.now() / 1000);
        const target = locked.find((row) => row.id === tokenId);
        if (target == null || !target.active || target.expires_at <= now) {
            return false;
        }

        await getDb()
            .delete(passwordResetTokens)
            .where(eq(passwordResetTokens.user_id, userId));

        return true;
    }

    async activateByToken(token: string): Promise<boolean> {
        const updated = await getDb()
            .update(passwordResetTokens)
            .set({ active: true })
            .where(and(eq(passwordResetTokens.token, hashOneTimeToken(token)), eq(passwordResetTokens.active, false)))
            .returning({ id: passwordResetTokens.id });

        return updated.length > 0;
    }

    async deleteByToken(token: string): Promise<boolean> {
        await getDb()
            .delete(passwordResetTokens)
            .where(eq(passwordResetTokens.token, hashOneTimeToken(token)));

        return true;
    }
}
