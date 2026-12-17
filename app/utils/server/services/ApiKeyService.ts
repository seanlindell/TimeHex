import { createHash } from "node:crypto";
import type { ApiKeyView } from "~~/shared/types/view/ApiKeyView";
import type { NewApiKeyView } from "~~/shared/types/view/NewApiKeyView";
import { CredentialSupersededError, type IApiKeyService } from "./interfaces/IApiKeyService";
import type { IApiKeyRepository, ApiKeyAuth } from "../repositories/interfaces/IApiKeyRepository";
import { parseApiKeyName, parsePositiveInt32 } from "~~/shared/utils/inputValidation";

interface ApiKeyServiceDependencies {
  apiKeyRepository: IApiKeyRepository;
}

export class ApiKeyService implements IApiKeyService {

    private apiKeyRepository: IApiKeyRepository;

    constructor({ apiKeyRepository }: ApiKeyServiceDependencies) {
        this.apiKeyRepository = apiKeyRepository;
    }

    async getApiKeys(userId: number): Promise<ApiKeyView[]> {
        const keys = await this.apiKeyRepository.getApiKeysByUserId(userId);

        return keys.map((key) => ({
            Id: key.id,
            Name: key.name,
            Permission: key.permission,
            CreatedAt: key.created_at,
        }));
    }

    async createApiKey(userId: number, name: string, permission: "read_only" | "edit", sessionVersion: number): Promise<NewApiKeyView | null> {
        const normalizedName = parseApiKeyName(name);
        if (normalizedName == null || (permission !== "read_only" && permission !== "edit")) {
            return null;
        }

        // The plaintext key is returned to the caller exactly once below; only
        // its hash is persisted so a leak of the table never exposes usable keys.
        const newKey = crypto.randomUUID();

        const id = await this.apiKeyRepository.createApiKey({
            user_id: userId,
            key_hash: this.hashKey(newKey),
            name: normalizedName,
            permission: permission,
            created_at: Date.now(),
        }, sessionVersion);
        if (id == null) throw new CredentialSupersededError();

        return { Id: id, Key: newKey };
    }

    async authenticateApiKey(rawKey: string): Promise<ApiKeyAuth | null> {
        if (!rawKey) return null;

        return await this.apiKeyRepository.getApiKeyAuthByKeyHash(this.hashKey(rawKey));
    }

    async deleteApiKey(userId: number, apiKeyId: number): Promise<boolean> {
        const validId = parsePositiveInt32(apiKeyId);
        if (validId == null) return false;

        return await this.apiKeyRepository.deleteApiKey(validId, userId);
    }

    /** SHA-256 (hex) of an API key. Fast and sufficient for high-entropy random tokens. */
    private hashKey(rawKey: string): string {
        return createHash("sha256").update(rawKey).digest("hex");
    }
}
