import { logServerError } from "~~/shared/server/errorLog";
import { createHash } from "node:crypto";
import { createRemoteJWKSet, jwtVerify, SignJWT } from "jose";
import type { JWTVerifyGetKey } from "jose";
import type { IAppleAuthService, AppleIdentity } from "./interfaces/IAppleAuthService";

const APPLE_ISSUER = "https://appleid.apple.com";
const APPLE_JWKS_URL = "https://appleid.apple.com/auth/keys";
// Audience of the HS256 link tokens minted for the web link flow, so they can
// never be confused with any other JWT signed with the session password.
const LINK_TOKEN_AUDIENCE = "timehex:apple-link";
// Audience of the HS256 token recording positive Apple web sign-in intent.
const SIGNIN_TOKEN_AUDIENCE = "timehex:apple-signin";
// Audience of the token that carries a verified Apple identity from the
// cross-site callback to the same-site request that finishes the link.
const PENDING_LINK_TOKEN_AUDIENCE = "timehex:apple-link-pending";

export class AppleAuthService implements IAppleAuthService {

    private jwks: JWTVerifyGetKey | null = null;

    /**
     * Overridable in tests to verify against a local key instead of Apple's
     * JWKS. Created lazily so constructing the service never touches the
     * network; createRemoteJWKSet caches fetched keys across calls.
     */
    protected getKeyResolver(): JWTVerifyGetKey {
        if (this.jwks == null) {
            this.jwks = createRemoteJWKSet(new URL(APPLE_JWKS_URL));
        }
        return this.jwks;
    }

    async verifyIdentityToken(identityToken: string, rawNonce?: string): Promise<AppleIdentity | null> {
        // The audiences we accept: the iOS app's bundle ID, plus (later) a
        // Services ID for web sign-in. Comma-separated env var; fail closed
        // when unconfigured.
        const audiences = (process.env.APPLE_CLIENT_IDS ?? "")
            .split(",")
            .map((clientId) => clientId.trim())
            .filter((clientId) => clientId.length > 0);

        if (audiences.length === 0) {
            console.error("AppleAuthService: APPLE_CLIENT_IDS is not configured, rejecting identity token");
            return null;
        }

        try {
            const { payload } = await jwtVerify(identityToken, this.getKeyResolver(), {
                issuer: APPLE_ISSUER,
                audience: audiences,
            });

            if (typeof payload.sub !== "string" || payload.sub.length === 0) {
                return null;
            }

            if (rawNonce != null) {
                const expectedNonce = createHash("sha256").update(rawNonce).digest("hex");
                if (payload.nonce !== expectedNonce) {
                    return null;
                }
            }

            // Apple sends email_verified / is_private_email as booleans or the
            // strings "true"/"false" depending on the flow.
            return {
                AppleUserId: payload.sub,
                Email: typeof payload.email === "string" ? payload.email : null,
                EmailVerified: payload.email_verified === true || payload.email_verified === "true",
                IsPrivateEmail: payload.is_private_email === true || payload.is_private_email === "true",
            };
        } catch (error) {
            logServerError("AppleAuthService: identity token verification failed", error);
            return null;
        }
    }

    private resolveSigningSecret(signingSecret?: string | null): string | null {
        const value = signingSecret !== undefined ? signingSecret : process.env.NUXT_SESSION_PASSWORD;
        return typeof value === "string" && value.length > 0 ? value : null;
    }

    async createLinkToken(
        userId: number,
        ttlSeconds: number = 60 * 10,
        oauthState?: string,
        signingSecret?: string | null,
    ): Promise<string | null> {
        const secret = this.resolveSigningSecret(signingSecret);

        if (!secret) {
            console.error("AppleAuthService: session secret is not configured, cannot mint link token");
            return null;
        }

        return await new SignJWT(oauthState !== undefined ? { state: oauthState } : {})
            .setProtectedHeader({ alg: "HS256" })
            .setSubject(String(userId))
            .setAudience(LINK_TOKEN_AUDIENCE)
            .setIssuedAt()
            .setExpirationTime(`${ttlSeconds}s`)
            .sign(new TextEncoder().encode(secret));
    }

    async verifyLinkToken(
        linkToken: string,
        expectedState?: string,
        signingSecret?: string | null,
    ): Promise<number | null> {
        const secret = this.resolveSigningSecret(signingSecret);

        if (!secret) {
            return null;
        }

        try {
            const { payload } = await jwtVerify(linkToken, new TextEncoder().encode(secret), {
                audience: LINK_TOKEN_AUDIENCE,
            });

            if (expectedState !== undefined) {
                if (expectedState.length === 0 || payload.state !== expectedState) {
                    return null;
                }
            } else if (payload.state !== undefined) {
                return null;
            }

            const userId = Number(payload.sub);
            return Number.isInteger(userId) && userId > 0 ? userId : null;
        } catch {
            return null;
        }
    }

    async createSigninToken(
        oauthState?: string,
        ttlSeconds: number = 60 * 10,
        signingSecret?: string | null,
    ): Promise<string | null> {
        const secret = this.resolveSigningSecret(signingSecret);

        if (!secret) {
            console.error("AppleAuthService: session secret is not configured, cannot mint sign-in token");
            return null;
        }

        return await new SignJWT(oauthState !== undefined ? { state: oauthState } : {})
            .setProtectedHeader({ alg: "HS256" })
            .setAudience(SIGNIN_TOKEN_AUDIENCE)
            .setIssuedAt()
            .setExpirationTime(`${ttlSeconds}s`)
            .sign(new TextEncoder().encode(secret));
    }

    async verifySigninToken(
        token: string,
        expectedState?: string,
        signingSecret?: string | null,
    ): Promise<boolean> {
        const secret = this.resolveSigningSecret(signingSecret);

        if (!secret) {
            return false;
        }

        try {
            const { payload } = await jwtVerify(token, new TextEncoder().encode(secret), {
                audience: SIGNIN_TOKEN_AUDIENCE,
            });

            if (expectedState !== undefined) {
                return expectedState.length > 0 && payload.state === expectedState;
            }
            return payload.state === undefined;
        } catch {
            return false;
        }
    }

    async createPendingLinkToken(
        userId: number,
        identity: AppleIdentity,
        signingSecret?: string | null,
    ): Promise<string | null> {
        const secret = this.resolveSigningSecret(signingSecret);

        if (!secret) {
            console.error("AppleAuthService: session secret is not configured, cannot mint pending link token");
            return null;
        }

        return await new SignJWT({
            appleUserId: identity.AppleUserId,
            email: identity.Email,
            emailVerified: identity.EmailVerified,
            isPrivateEmail: identity.IsPrivateEmail,
        })
            .setProtectedHeader({ alg: "HS256" })
            .setSubject(String(userId))
            .setAudience(PENDING_LINK_TOKEN_AUDIENCE)
            .setIssuedAt()
            .setExpirationTime("2m")
            .sign(new TextEncoder().encode(secret));
    }

    async verifyPendingLinkToken(
        token: string,
        signingSecret?: string | null,
    ): Promise<{ UserId: number; Identity: AppleIdentity } | null> {
        const secret = this.resolveSigningSecret(signingSecret);

        if (!secret) {
            return null;
        }

        try {
            const { payload } = await jwtVerify(token, new TextEncoder().encode(secret), {
                audience: PENDING_LINK_TOKEN_AUDIENCE,
            });

            const userId = Number(payload.sub);
            if (!Number.isInteger(userId) || userId <= 0) return null;
            if (typeof payload.appleUserId !== "string" || payload.appleUserId.length === 0) return null;

            return {
                UserId: userId,
                Identity: {
                    AppleUserId: payload.appleUserId,
                    Email: typeof payload.email === "string" ? payload.email : null,
                    EmailVerified: payload.emailVerified === true,
                    IsPrivateEmail: payload.isPrivateEmail === true,
                },
            };
        } catch {
            return null;
        }
    }
}
