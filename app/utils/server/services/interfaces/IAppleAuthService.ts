/** The verified claims extracted from an Apple identity token. */
export type AppleIdentity = {
  /** Apple's stable per-team user identifier (the token's `sub` claim). */
  AppleUserId: string;
  /**
   * The email Apple asserts for the user, possibly an @privaterelay.appleid.com
   * relay address. Null when the token carries no email claim.
   */
  Email: string | null;
  /** Whether Apple asserts the email is verified. */
  EmailVerified: boolean;
  /** Whether the email is an Apple private-relay address. */
  IsPrivateEmail: boolean;
};

export interface IAppleAuthService {
  /**
   * Verify an Apple identity token (signature against Apple's JWKS, issuer,
   * audience, and expiry) and return its identity claims, or null when the
   * token is invalid. When `rawNonce` is provided, the token's `nonce` claim
   * must equal the SHA-256 hex digest of it (the client passes that digest to
   * ASAuthorizationRequest).
   */
  verifyIdentityToken(identityToken: string, rawNonce?: string): Promise<AppleIdentity | null>;

  /**
   * Mint a short-lived signed token carrying `userId`, used to bind an OAuth
   * account-link callback to the local account that started it. For Apple it
   * also survives the cross-site form_post where the Lax session is absent.
   * Null when the session password isn't configured.
   */
  createLinkToken(userId: number): Promise<string | null>;

  /** Verify a link token and return its user id, or null when invalid/expired. */
  verifyLinkToken(linkToken: string): Promise<number | null>;
}
