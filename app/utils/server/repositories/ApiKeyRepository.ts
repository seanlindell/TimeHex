import { eq, and, sql } from "drizzle-orm";
import { getDb } from "~~/shared/db";
import { apiKeys, users } from "~~/shared/db/schema";
import type { IApiKeyRepository, ApiKeyAuth } from "./interfaces/IApiKeyRepository";
import type { ApiKey } from "~~/shared/types/repository/ApiKey";

export class ApiKeyRepository implements IApiKeyRepository {

    async getApiKeysByUserId(userId: number): Promise<ApiKey[]> {
        return await getDb()
            .select()
            .from(apiKeys)
            .where(eq(apiKeys.user_id, userId));
    }

    async getApiKeyAuthByKeyHash(keyHash: string): Promise<ApiKeyAuth | null> {
        const result = await getDb()
            .select({
                id: users.id,
                apiKeyId: apiKeys.id,
                name: users.username,
                email: users.email,
                emailVerified: users.email_verified,
                permission: apiKeys.permission,
                suspendedUntil: users.suspended_until,
            })
            .from(apiKeys)
            .innerJoin(users, eq(apiKeys.user_id, users.id))
            .where(eq(apiKeys.key_hash, keyHash));

        return result.length > 0 ? result[0]! : null;
    }

    async createApiKey(apiKey: Omit<ApiKey, "id">, sessionVersion: number): Promise<number | null> {
        const inserted = await getDb().execute<{ id: number }>(sql`
            INSERT INTO ${apiKeys} (user_id, key_hash, name, permission, created_at)
            SELECT ${users.id}, ${apiKey.key_hash}, ${apiKey.name}, ${apiKey.permission}, ${apiKey.created_at}
            FROM ${users}
            WHERE ${users.id} = ${apiKey.user_id} AND ${users.session_version} = ${sessionVersion}
            FOR SHARE
            RETURNING id
        `);

        return inserted.rows[0]?.id ?? null;
    }

    async deleteApiKey(apiKeyId: number, userId: number): Promise<boolean> {
        const deleted = await getDb()
            .delete(apiKeys)
            .where(
                and(
                    eq(apiKeys.id, apiKeyId),
                    eq(apiKeys.user_id, userId),
                ),
            )
            .returning({ id: apiKeys.id });

        return deleted.length > 0;
    }

    async deleteApiKeysByUserId(userId: number): Promise<boolean> {
        await getDb()
            .delete(apiKeys)
            .where(eq(apiKeys.user_id, userId));

        return true;
    }
}
