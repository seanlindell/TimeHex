import { eq } from "drizzle-orm";
import { getDb } from "~~/shared/db";
import { accountDeletionTokens } from "~~/shared/db/schema";
import type { IAccountDeletionTokenRepository } from "./interfaces/IAccountDeletionTokenRepository";
import type { AccountDeletionToken } from "~~/shared/types/repository/AccountDeletionToken";

export class AccountDeletionTokenRepository implements IAccountDeletionTokenRepository {

    async getTokenByToken(token: string): Promise<AccountDeletionToken | null> {
        const result = await getDb()
            .select()
            .from(accountDeletionTokens)
            .where(eq(accountDeletionTokens.token, token));

        return result.length > 0 ? result[0]! : null;
    }

    async createToken(token: Omit<AccountDeletionToken, "id">): Promise<boolean> {
        await getDb()
            .insert(accountDeletionTokens)
            .values(token);

        return true;
    }

    async deleteTokensByUserId(userId: number): Promise<boolean> {
        await getDb()
            .delete(accountDeletionTokens)
            .where(eq(accountDeletionTokens.user_id, userId));

        return true;
    }

    async deleteByToken(token: string): Promise<boolean> {
        await getDb()
            .delete(accountDeletionTokens)
            .where(eq(accountDeletionTokens.token, token));

        return true;
    }
}
