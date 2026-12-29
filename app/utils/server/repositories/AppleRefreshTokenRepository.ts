import { and, eq, isNotNull, notExists } from "drizzle-orm";
import { getDb } from "~~/shared/db";
import { appleRefreshTokens, users } from "~~/shared/db/schema";
import type { IAppleRefreshTokenRepository } from "./interfaces/IAppleRefreshTokenRepository";
import type { AppleRefreshToken } from "~~/shared/types/repository/AppleRefreshToken";

export class AppleRefreshTokenRepository implements IAppleRefreshTokenRepository {

    async upsertToken(token: Omit<AppleRefreshToken, "id">): Promise<void> {
        await getDb()
            .insert(appleRefreshTokens)
            .values(token)
            .onConflictDoUpdate({
                target: [appleRefreshTokens.user_id, appleRefreshTokens.client_id],
                set: { sealed_token: token.sealed_token },
            });
    }

    async takeTokensByUserId(userId: number): Promise<AppleRefreshToken[]> {
        return await getDb()
            .delete(appleRefreshTokens)
            .where(eq(appleRefreshTokens.user_id, userId))
            .returning();
    }

    async deleteTokensIfAppleUnlinked(userId: number): Promise<void> {
        const linked = getDb()
            .select({ id: users.id })
            .from(users)
            .where(and(eq(users.id, userId), isNotNull(users.apple_id)));

        await getDb()
            .delete(appleRefreshTokens)
            .where(and(eq(appleRefreshTokens.user_id, userId), notExists(linked)));
    }
}
