import type { ApiKeyView } from "~~/shared/types/view/ApiKeyView";
import type { NewApiKeyView } from "~~/shared/types/view/NewApiKeyView";
import type { ApiKeyAuth } from "../../repositories/interfaces/IApiKeyRepository";

/**
 * The credential a key was asked for with was superseded while the key was
 * being made: a password reset or change raised the account's session
 * version after the caller proved the old one (#287). No key was created.
 */
export class CredentialSupersededError extends Error {
  constructor() {
    super("The account's sign-ins were ended while this key was being created");
    this.name = "CredentialSupersededError";
  }
}

export interface IApiKeyService {
  getApiKeys(userId: number): Promise<ApiKeyView[]>;

  /**
   * Create a key, or null when the name or permission is invalid.
   * `sessionVersion` is the account's session version the caller's
   * credential was proved under (the session's, or the one read with the
   * password or provider identity); when the account has moved past it, or
   * no longer exists, nothing is created and `CredentialSupersededError` is
   * thrown, so a key cannot outlive the reset that ended its credential.
   */
  createApiKey(userId: number, name: string, permission: "read_only" | "edit", sessionVersion: number): Promise<NewApiKeyView | null>;

  /** Resolves a raw (plaintext) API key to its owning user and permission, or null if it is invalid. */
  authenticateApiKey(rawKey: string): Promise<ApiKeyAuth | null>;

  deleteApiKey(userId: number, apiKeyId: number): Promise<boolean>;
}
