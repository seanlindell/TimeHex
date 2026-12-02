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
   * `ttlSeconds` defaults to 600 (10 minutes); callers with a shorter cookie
   * lifetime pass that lifetime so the JWT and cookie expire together.
   * When `oauthState` is supplied, the token is bound to that exact OAuth
   * `state` value. Null when the session password isn't configured.
   */
  createLinkToken(
    userId: number,
    ttlSeconds?: number,
    oauthState?: string,
    signingSecret?: string | null,
  ): Promise<string | null>;

  /**
   * Verify a link token and return its user id, or null when invalid/expired.
   * When `expectedState` is provided, the token must carry a matching `state`
   * claim; when omitted, the token must be unbound (`state` absent).
   */
  verifyLinkToken(
    linkToken: string,
    expectedState?: string,
    signingSecret?: string | null,
  ): Promise<number | null>;

  /**
   * Mint a short-lived signed token recording positive Apple web sign-in
   * intent (distinct from linking). Bound to `oauthState` once GET
   * `/api/auth/appleweb` issues the OAuth redirect. Null when the session
   * password isn't configured.
   */
  createSigninToken(
    oauthState?: string,
    ttlSeconds?: number,
    signingSecret?: string | null,
  ): Promise<string | null>;

  /**
   * Verify a sign-in intent token. When `expectedState` is provided, the token
   * must carry a matching `state` claim; when omitted, `state` must be absent.
   */
  verifySigninToken(
    token: string,
    expectedState?: string,
    signingSecret?: string | null,
  ): Promise<boolean>;

  /**
   * Mint a two-minute signed token carrying the account a web Apple link was
   * started for and the Apple identity the callback verified. Apple's
   * callback is a cross-site form_post with no session cookie, so the link is
   * finished on the next, same-browser request, where the session is present
   * and must still be that account (`/api/auth/applelinkfinish`). Null when
   * the session password isn't configured.
   */
  createPendingLinkToken(
    userId: number,
    identity: AppleIdentity,
    signingSecret?: string | null,
  ): Promise<string | null>;

  /** Verify a pending-link token, or null when invalid/expired. */
  verifyPendingLinkToken(
    token: string,
    signingSecret?: string | null,
  ): Promise<{ UserId: number; Identity: AppleIdentity } | null>;
}
