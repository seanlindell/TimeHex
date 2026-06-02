import type { ApiKeyView } from "~~/shared/types/view/ApiKeyView";
import type { NewApiKeyView } from "~~/shared/types/view/NewApiKeyView";
import type { IApiKeyService } from "./interfaces/IApiKeyService";
import type { IApiKeyRepository } from "../repositories/interfaces/IApiKeyRepository";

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

    async createApiKey(userId: number, name: string, permission: "read_only" | "edit"): Promise<NewApiKeyView | null> {
        if (!name || !permission || !["read_only", "edit"].includes(permission)) {
            return null;
        }

        const newKey = crypto.randomUUID();

        const id = await this.apiKeyRepository.createApiKey({
            user_id: userId,
            key: newKey,
            name: name,
            permission: permission,
            created_at: Date.now(),
        });

        return { Id: id, Key: newKey };
    }

    async deleteApiKey(userId: number, apiKeyId: number): Promise<boolean> {
        if (!apiKeyId) return false;

        return await this.apiKeyRepository.deleteApiKey(apiKeyId, userId);
    }
}
