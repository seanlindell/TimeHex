import type { ApiKey } from "~~/shared/types/repository/ApiKey";

/** The authenticated user identity resolved from an API key. */
export type ApiKeyAuth = {
    id: number;
    /** The key's own id, as opposed to the account's. */
    apiKeyId: number;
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

    /**
     * Insert the key only while the owning account is still at
     * `sessionVersion`, the version the caller's credential was proved under
     * (#287). One INSERT … SELECT that takes a share lock on the account row:
     * a password reset in progress holds that row's update lock until it
     * commits, so the insert waits, re-reads the raised version and inserts
     * nothing; a reset that starts after the insert waits for it, and its key
     * deletion then sees the new key. Returns the new id, or null when the
     * account is gone or its version has moved on.
     */
    createApiKey(apiKey: Omit<ApiKey, "id">, sessionVersion: number): Promise<number | null>;

    deleteApiKey(apiKeyId: number, userId: number): Promise<boolean>;

    deleteApiKeysByUserId(userId: number): Promise<boolean>;
}
