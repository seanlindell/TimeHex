import type { ApiKey } from "~~/shared/types/repository/ApiKey";

export interface IApiKeyRepository {

    getApiKeysByUserId(userId: number): Promise<ApiKey[]>;

    createApiKey(apiKey: Omit<ApiKey, "id">): Promise<number>;

    deleteApiKey(apiKeyId: number, userId: number): Promise<boolean>;
}
