import { eq, and } from "drizzle-orm";
import { db } from "~~/shared/db";
import { apiKeys } from "~~/shared/db/schema";
import type { IApiKeyRepository } from "./interfaces/IApiKeyRepository";
import type { ApiKey } from "~~/shared/types/repository/ApiKey";

export class ApiKeyRepository implements IApiKeyRepository {

    async getApiKeysByUserId(userId: number): Promise<ApiKey[]> {
        return await db
            .select()
            .from(apiKeys)
            .where(eq(apiKeys.user_id, userId));
    }

    async createApiKey(apiKey: Omit<ApiKey, "id">): Promise<number> {
        const inserted = await db
            .insert(apiKeys)
            .values(apiKey)
            .returning({ id: apiKeys.id });

        return inserted[0]!.id;
    }

    async deleteApiKey(apiKeyId: number, userId: number): Promise<boolean> {
        await db
            .delete(apiKeys)
            .where(
                and(
                    eq(apiKeys.id, apiKeyId),
                    eq(apiKeys.user_id, userId),
                ),
            );

        return true;
    }
}
