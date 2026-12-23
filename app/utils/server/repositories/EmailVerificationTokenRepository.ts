import { and, asc, eq, gt, isNull, sql } from "drizzle-orm";
import { getDb } from "~~/shared/db";
import { hashOneTimeToken } from "./oneTimeToken";
import { emailVerificationTokens } from "~~/shared/db/schema";
import type { IEmailVerificationTokenRepository } from "./interfaces/IEmailVerificationTokenRepository";
import type { EmailVerificationToken } from "~~/shared/types/repository/EmailVerificationToken";

export class EmailVerificationTokenRepository implements IEmailVerificationTokenRepository {

    async getTokenByToken(token: string): Promise<EmailVerificationToken | null> {
        const result = await getDb()
            .select()
            .from(emailVerificationTokens)
            .where(and(eq(emailVerificationTokens.token, hashOneTimeToken(token)), eq(emailVerificationTokens.active, true)));

        return result.length > 0 ? result[0]! : null;
    }

    async createToken(token: Omit<EmailVerificationToken, "id">): Promise<boolean> {
        await getDb()
            .insert(emailVerificationTokens)
            .values({ ...token, token: hashOneTimeToken(token.token) });

        return true;
    }

    async deleteExpired(currentTime: number): Promise<boolean> {
        // Bounded, id-ordered SKIP LOCKED sweep so background housekeeping
        // never blocks on or deadlocks with foreground verification or email change.
        await getDb().execute(sql`
            DELETE FROM email_verification_tokens
            WHERE id IN (
                SELECT id FROM email_verification_tokens
                WHERE expires_at <= ${currentTime}
                ORDER BY id ASC
                LIMIT 100
                FOR UPDATE SKIP LOCKED
            )
        `);

        return true;
    }

    async consumeToken(tokenId: number, currentTime: number): Promise<boolean> {
        const updated = await getDb()
            .update(emailVerificationTokens)
            .set({ used_at: currentTime })
            .where(
                and(
                    eq(emailVerificationTokens.id, tokenId),
                    eq(emailVerificationTokens.active, true),
                    isNull(emailVerificationTokens.used_at),
                    gt(emailVerificationTokens.expires_at, currentTime),
                ),
            )
            .returning({ id: emailVerificationTokens.id });

        return updated.length > 0;
    }

    async deleteTokensByUserId(userId: number): Promise<boolean> {
        await getDb()
            .select({ id: emailVerificationTokens.id })
            .from(emailVerificationTokens)
            .where(eq(emailVerificationTokens.user_id, userId))
            .orderBy(asc(emailVerificationTokens.id))
            .for("update");

        await getDb()
            .delete(emailVerificationTokens)
            .where(eq(emailVerificationTokens.user_id, userId));

        return true;
    }

    async activateByToken(token: string): Promise<boolean> {
        const updated = await getDb()
            .update(emailVerificationTokens)
            .set({ active: true })
            .where(and(eq(emailVerificationTokens.token, hashOneTimeToken(token)), eq(emailVerificationTokens.active, false)))
            .returning({ id: emailVerificationTokens.id });

        return updated.length > 0;
    }

    async deleteByToken(token: string): Promise<boolean> {
        await getDb()
            .delete(emailVerificationTokens)
            .where(eq(emailVerificationTokens.token, hashOneTimeToken(token)));

        return true;
    }
}
