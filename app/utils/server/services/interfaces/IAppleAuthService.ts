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

/**
 * Signed state carried in the single `apple_oauth_flow` cookie from
 * `/api/auth/applestart` or `/api/auth/applelink` through Apple's cross-site
 * `form_post` callback at `POST /api/auth/appleweb`.
 */
export type AppleWebFlow =
  | {
    Intent: "signin";
    State: string;
    Timezone: string | null;
  }
  | {
    Intent: "link";
    State: string;
    UserId: number;
    SessionKey: string | null;
  };

/** Verified payload of the short-lived SameSite=Lax `apple_link_pending` cookie. */
export type ApplePendingLink = {
  UserId: number;
  State: string;
  SessionKey: string | null;
  Identity: AppleIdentity;
};

/** Configuration required to exchange an Apple web OAuth authorization code. */
export type AppleWebOAuthConfig = {
  teamId: string;
  keyId: string;
  privateKey: string;
  clientId: string;
  redirectURL: string;
  tokenURL?: string;
};

/** Verified `id_token` claims returned by Apple's token endpoint. */
export type AppleWebTokenPayload = {
  sub?: unknown;
  email?: unknown;
  email_verified?: unknown;
  is_private_email?: unknown;
};

export interface IAppleAuthService {
  /**
   * Verify an Apple identity token (signature against Apple's JWKS, issuer,
   * audience, and expiry) and return its identity claims, or null when the
   * token is invalid. The token's `nonce` claim must equal the SHA-256 hex
   * digest of `rawNonce` (the client passes that digest to
   * ASAuthorizationRequest); an empty `rawNonce` is refused (#287, SEC-4).
   */
  verifyIdentityToken(identityToken: string, rawNonce: string): Promise<AppleIdentity | null>;

  /**
   * Exchange a web Sign in with Apple authorization code at Apple's token
   * endpoint and verify the returned `id_token` against Apple's JWKS. Throws
   * a sanitized Error (without client secrets or authorization codes) on
   * failure.
   */
  exchangeWebAuthorizationCode(
    code: string,
    config: AppleWebOAuthConfig,
  ): Promise<AppleWebTokenPayload>;

  /**
   * Mint a short-lived signed token carrying `userId`, used by Google OAuth
   * account linking to bind the callback to the local account that started it.
   * Null when the session password isn't configured.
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
   * Mint a single short-lived signed token for the `apple_oauth_flow` cookie,
   * carrying the random OAuth `state`, the ceremony intent (`signin` with
   * optional signup timezone, or `link` with user id and initiating session
   * binding key). Null when the session secret isn't configured.
   */
  createFlowToken(
    flow: AppleWebFlow,
    ttlSeconds?: number,
    signingSecret?: string | null,
  ): Promise<string | null>;

  /**
   * Verify an `apple_oauth_flow` token and require its `state` claim to match
   * `expectedState`. Returns null when invalid, expired, or mismatched.
   */
  verifyFlowToken(
    token: string,
    expectedState: string,
    signingSecret?: string | null,
  ): Promise<AppleWebFlow | null>;

  /**
   * Mint a two-minute signed token carrying the account, attempt `state`,
   * initiating sign-in `sessionKey`, and verified Apple identity for the
   * same-site finish step (`/api/auth/applelinkfinish`). Null when the session
   * secret isn't configured.
   */
  createPendingLinkToken(
    userId: number,
    identity: AppleIdentity,
    state: string,
    sessionKey?: string | null,
    signingSecret?: string | null,
  ): Promise<string | null>;

  /** Verify a pending-link token, or null when invalid/expired. */
  verifyPendingLinkToken(
    token: string,
    signingSecret?: string | null,
  ): Promise<ApplePendingLink | null>;
}
