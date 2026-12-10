import { and, asc, eq } from "drizzle-orm";
import { getDb } from "~~/shared/db";
import { hashOneTimeToken } from "./oneTimeToken";
import { accountDeletionTokens } from "~~/shared/db/schema";
import type { IAccountDeletionTokenRepository } from "./interfaces/IAccountDeletionTokenRepository";
import type { AccountDeletionToken } from "~~/shared/types/repository/AccountDeletionToken";

export class AccountDeletionTokenRepository implements IAccountDeletionTokenRepository {

    async getTokenByToken(token: string): Promise<AccountDeletionToken | null> {
        const result = await getDb()
            .select()
            .from(accountDeletionTokens)
            .where(and(eq(accountDeletionTokens.token, hashOneTimeToken(token)), eq(accountDeletionTokens.active, true)));

        return result.length > 0 ? result[0]! : null;
    }

    async createToken(token: Omit<AccountDeletionToken, "id">): Promise<boolean> {
        await getDb()
            .insert(accountDeletionTokens)
            .values({ ...token, token: hashOneTimeToken(token.token) });

        return true;
    }

    async deleteTokensByUserId(userId: number): Promise<boolean> {
        await getDb()
            .select({ id: accountDeletionTokens.id })
            .from(accountDeletionTokens)
            .where(eq(accountDeletionTokens.user_id, userId))
            .orderBy(asc(accountDeletionTokens.id))
            .for("update");

        await getDb()
            .delete(accountDeletionTokens)
            .where(eq(accountDeletionTokens.user_id, userId));

        return true;
    }

    async activateByToken(token: string): Promise<boolean> {
        const updated = await getDb()
            .update(accountDeletionTokens)
            .set({ active: true })
            .where(and(eq(accountDeletionTokens.token, hashOneTimeToken(token)), eq(accountDeletionTokens.active, false)))
            .returning({ id: accountDeletionTokens.id });

        return updated.length > 0;
    }

    async deleteByToken(token: string): Promise<boolean> {
        await getDb()
            .delete(accountDeletionTokens)
            .where(eq(accountDeletionTokens.token, hashOneTimeToken(token)));

        return true;
    }
}
