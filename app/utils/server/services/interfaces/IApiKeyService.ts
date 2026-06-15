import type { ApiKeyView } from "~~/shared/types/view/ApiKeyView";
import type { NewApiKeyView } from "~~/shared/types/view/NewApiKeyView";
import type { ApiKeyAuth } from "../../repositories/interfaces/IApiKeyRepository";

export interface IApiKeyService {
  getApiKeys(userId: number): Promise<ApiKeyView[]>;

  createApiKey(userId: number, name: string, permission: "read_only" | "edit"): Promise<NewApiKeyView | null>;

  /** Resolves a raw (plaintext) API key to its owning user and permission, or null if it is invalid. */
  authenticateApiKey(rawKey: string): Promise<ApiKeyAuth | null>;

  deleteApiKey(userId: number, apiKeyId: number): Promise<boolean>;
}
