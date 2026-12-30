import { importPKCS8, SignJWT } from "jose";

/** What the calls to Apple's REST API share: the signing key and the errors. */

export const APPLE_ISSUER = "https://appleid.apple.com";

/** The "Sign in with Apple" key from the Apple Developer portal. */
export type AppleSigningKey = {
    teamId: string;
    keyId: string;
    privateKey: string;
};

/**
 * The key from the environment, or null when it is not all there. It belongs to
 * a primary App ID and the identifiers grouped with it, so the one configured
 * for the website also signs for the iOS app's bundle ID when the Services ID
 * is grouped with that app.
 */
export function appleSigningKeyFromEnv(): AppleSigningKey | null {
    const teamId = (process.env.NUXT_OAUTH_APPLE_TEAM_ID ?? "").trim();
    const keyId = (process.env.NUXT_OAUTH_APPLE_KEY_ID ?? "").trim();
    const privateKey = (process.env.NUXT_OAUTH_APPLE_PRIVATE_KEY ?? "").trim();
    return teamId && keyId && privateKey ? { teamId, keyId, privateKey } : null;
}

/** The short-lived `client_secret` Apple wants on every call, for one client. */
export async function createAppleClientSecret(key: AppleSigningKey, clientId: string): Promise<string> {
    const privateKey = await importPKCS8(key.privateKey.replace(/\\n/g, "\n"), "ES256");
    return await new SignJWT({ iss: key.teamId, aud: APPLE_ISSUER, sub: clientId })
        .setProtectedHeader({ alg: "ES256", kid: key.keyId })
        .setIssuedAt()
        .setExpirationTime("5m")
        .sign(privateKey);
}

/** The error codes Apple documents (ErrorResponse), which are safe to log. */
const APPLE_ERROR_CODES = new Set([
    "invalid_request",
    "invalid_client",
    "invalid_grant",
    "unauthorized_client",
    "unsupported_grant_type",
    "invalid_scope",
]);

/**
 * Apple refused a request. `code` reaches the log through `logServerError`, so
 * an operator can tell a key that does not cover the client (`INVALID_CLIENT`)
 * from an expired code (`INVALID_GRANT`). Holds nothing else Apple answered.
 */
export class AppleRequestError extends Error {
    readonly code: string;
    readonly status: number;

    constructor(action: string, status: number, appleError: unknown) {
        const known = typeof appleError === "string" && APPLE_ERROR_CODES.has(appleError) ? appleError : null;
        super(`${action} failed: ${known ?? `HTTP ${status}`}`);
        this.name = "AppleRequestError";
        this.status = status;
        this.code = known !== null ? known.toUpperCase() : `HTTP_${status}`;
    }
}
