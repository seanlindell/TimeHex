import type { AppleRefreshToken } from "~~/shared/types/repository/AppleRefreshToken";
import type { SealedAppleToken } from "./IAppleAuthService";

/**
 * Keeps the refresh token from a Sign in with Apple so that it can be revoked
 * when the account is deleted, as Apple asks (TN3194). Nothing else uses it,
 * and nothing depends on it: an instance without an Apple signing key, or a
 * failure at Apple, costs the revocation and never a sign-in or a deletion.
 */
export interface IAppleTokenService {

  /** Encrypt a refresh token for storage. Null when there is none, or no key to encrypt with. */
  sealToken(clientId: string, refreshToken: string | null | undefined): SealedAppleToken | null;

  /**
   * Save the token for the account, if `appleUserId` is still the Apple ID
   * linked to it. A null token saves nothing. Never throws.
   */
  saveToken(userId: number, appleUserId: string, token: SealedAppleToken | null): Promise<void>;

  /**
   * Remove the account's tokens and return them for `revokeTokens`. Call it
   * inside the transaction that unlinks or deletes the account, holding
   * `lockUserAuthTokens`, and revoke only after that has committed.
   */
  takeTokens(userId: number): Promise<AppleRefreshToken[]>;

  /**
   * Revoke the tokens at Apple. True when there was at least one and Apple
   * accepted them all, so the app is off the user's Apple Account. Never
   * throws, and gives up after a few seconds.
   */
  revokeTokens(tokens: AppleRefreshToken[]): Promise<boolean>;
}
