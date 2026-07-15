import { createHash } from "node:crypto";
import { createRemoteJWKSet, jwtVerify } from "jose";
import type { JWTVerifyGetKey } from "jose";
import type { IAppleAuthService, AppleIdentity } from "./interfaces/IAppleAuthService";

const APPLE_ISSUER = "https://appleid.apple.com";
const APPLE_JWKS_URL = "https://appleid.apple.com/auth/keys";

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
            console.error("AppleAuthService: identity token verification failed", error);
            return null;
        }
    }
}
