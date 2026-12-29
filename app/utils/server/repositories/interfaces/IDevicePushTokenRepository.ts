import type { DevicePushToken } from "~~/shared/types/repository/DevicePushToken";

/**
 * The push tokens of signed-in devices. Nothing here deletes them by account:
 * they go with their API key, by cascade.
 */
export interface IDevicePushTokenRepository {

    /** Every token registered under one of the account's API keys. */
    getTokensByUserId(userId: number): Promise<DevicePushToken[]>;

    /**
     * Lock the API key's row until the transaction ends, so registrations for
     * one key take turns and none lands on a key that is being deleted.
     * False when the key is gone.
     */
    lockApiKey(apiKeyId: number): Promise<boolean>;

    /** Save the key's token of this kind, replacing its earlier one. */
    upsertToken(token: Omit<DevicePushToken, "id">): Promise<void>;

    /** Delete this token wherever another key, or another kind, holds it. */
    deleteTokenElsewhere(token: Pick<DevicePushToken, "api_key_id" | "kind" | "token">): Promise<void>;

    /** Delete one token of the key. False when the key does not hold it. */
    deleteTokenByApiKeyId(apiKeyId: number, token: string): Promise<boolean>;

    /** Delete tokens that no longer reach anything, whichever key holds them. */
    deleteTokens(tokens: string[]): Promise<void>;
}
