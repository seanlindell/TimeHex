import type { ApiKeyView } from "~~/shared/types/view/ApiKeyView";
import type { NewApiKeyView } from "~~/shared/types/view/NewApiKeyView";

export interface IApiKeyService {
  getApiKeys(userId: number): Promise<ApiKeyView[]>;

  createApiKey(userId: number, name: string, permission: "read_only" | "edit"): Promise<NewApiKeyView | null>;

  deleteApiKey(userId: number, apiKeyId: number): Promise<boolean>;
}
