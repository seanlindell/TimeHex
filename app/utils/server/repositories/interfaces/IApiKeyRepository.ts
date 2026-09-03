import type { ApiKey } from "~~/shared/types/repository/ApiKey";

/** The authenticated user identity resolved from an API key. */
export type ApiKeyAuth = {
    id: number;
    name: string;
    email: string;
    emailVerified: boolean;
    permission: "read_only" | "edit";
    /**
     * The owning account's suspension expiry (epoch ms), or null. Carried on
     * the auth row because the key lookup already joins `users`, so enforcing
     * suspension on the API-key path costs no extra query.
     */
    suspendedUntil: number | null;
};

export interface IApiKeyRepository {

    getApiKeysByUserId(userId: number): Promise<ApiKey[]>;

    /** Resolves an API key (by its SHA-256 hash) to its owning user and the key's permission, or null if not found. */
    getApiKeyAuthByKeyHash(keyHash: string): Promise<ApiKeyAuth | null>;

    createApiKey(apiKey: Omit<ApiKey, "id">): Promise<number>;

    deleteApiKey(apiKeyId: number, userId: number): Promise<boolean>;

    deleteApiKeysByUserId(userId: number): Promise<boolean>;
}
