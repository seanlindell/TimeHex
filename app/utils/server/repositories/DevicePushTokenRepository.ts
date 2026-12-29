import { and, eq, getTableColumns, inArray, ne, or } from "drizzle-orm";
import { getDb } from "~~/shared/db";
import { apiKeys, devicePushTokens } from "~~/shared/db/schema";
import type { DevicePushToken } from "~~/shared/types/repository/DevicePushToken";
import type { IDevicePushTokenRepository } from "./interfaces/IDevicePushTokenRepository";

export class DevicePushTokenRepository implements IDevicePushTokenRepository {

    async getTokensByUserId(userId: number): Promise<DevicePushToken[]> {
        return await getDb()
            .select(getTableColumns(devicePushTokens))
            .from(devicePushTokens)
            .innerJoin(apiKeys, eq(devicePushTokens.api_key_id, apiKeys.id))
            .where(eq(apiKeys.user_id, userId));
    }

    async lockApiKey(apiKeyId: number): Promise<boolean> {
        const rows = await getDb()
            .select({ id: apiKeys.id })
            .from(apiKeys)
            .where(eq(apiKeys.id, apiKeyId))
            .for("no key update");

        return rows.length > 0;
    }

    async upsertToken(token: Omit<DevicePushToken, "id">): Promise<void> {
        await getDb()
            .insert(devicePushTokens)
            .values(token)
            .onConflictDoUpdate({
                target: [devicePushTokens.api_key_id, devicePushTokens.kind],
                set: { platform: token.platform, token: token.token, updated_at: token.updated_at },
            });
    }

    async deleteTokenElsewhere({ api_key_id, kind, token }: Pick<DevicePushToken, "api_key_id" | "kind" | "token">): Promise<void> {
        await getDb()
            .delete(devicePushTokens)
            .where(and(
                eq(devicePushTokens.token, token),
                or(ne(devicePushTokens.api_key_id, api_key_id), ne(devicePushTokens.kind, kind)),
            ));
    }

    async deleteTokenByApiKeyId(apiKeyId: number, token: string): Promise<boolean> {
        const deleted = await getDb()
            .delete(devicePushTokens)
            .where(and(eq(devicePushTokens.api_key_id, apiKeyId), eq(devicePushTokens.token, token)))
            .returning({ id: devicePushTokens.id });

        return deleted.length > 0;
    }

    async deleteTokens(tokens: string[]): Promise<void> {
        await getDb()
            .delete(devicePushTokens)
            .where(inArray(devicePushTokens.token, tokens));
    }
}
