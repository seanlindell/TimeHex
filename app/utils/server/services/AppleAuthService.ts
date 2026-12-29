import { logServerError } from "~~/shared/server/errorLog";
import { createHash } from "node:crypto";
import { createRemoteJWKSet, jwtVerify, SignJWT } from "jose";
import type { JWTPayload, JWTVerifyGetKey } from "jose";
import type {
    IAppleAuthService,
    AppleIdentity,
    ApplePendingLink,
    AppleWebFlow,
    AppleWebOAuthConfig,
    AppleWebTokenPayload,
    SealedAppleToken,
    VerifiedAppleIdentity,
} from "./interfaces/IAppleAuthService";
import { normalizeEmail } from "~~/shared/utils/email";
import type { AppleSigningKey } from "../appleClient";
import { APPLE_ISSUER, AppleRequestError, appleSigningKeyFromEnv, createAppleClientSecret } from "../appleClient";

const APPLE_TOKEN_URL = "https://appleid.apple.com/auth/token";
const APPLE_JWKS = createRemoteJWKSet(new URL("https://appleid.apple.com/auth/keys"));
// The sign-in waits for this exchange but does not depend on it.
const NATIVE_EXCHANGE_TIMEOUT_MS = 5_000;
const LINK_TOKEN_AUDIENCE = "timehex:apple-link";
const FLOW_TOKEN_AUDIENCE = "timehex:apple-flow";
const PENDING_LINK_TOKEN_AUDIENCE = "timehex:apple-link-pending";

export class AppleAuthService implements IAppleAuthService {
    protected getKeyResolver(): JWTVerifyGetKey {
        return APPLE_JWKS;
    }

    private getAllowedClientIds(): string[] {
        return (process.env.APPLE_CLIENT_IDS ?? "")
            .split(",")
            .map((id) => id.trim())
            .filter((id) => id.length > 0);
    }

    private resolveSigningSecret(signingSecret?: string | null): string | null {
        if (signingSecret !== undefined) {
            return typeof signingSecret === "string" && signingSecret.length > 0 ? signingSecret : null;
        }
        const envSecret = process.env.NUXT_SESSION_PASSWORD;
        return typeof envSecret === "string" && envSecret.length > 0 ? envSecret : null;
    }

    async verifyIdentityToken(identityToken: string, rawNonce: string): Promise<VerifiedAppleIdentity | null> {
        // The nonce is what ties the token to the sign-in that asked for it;
        // without one a captured token could be replayed for its lifetime to
        // mint further device keys (#287, SEC-4).
        if (typeof rawNonce !== "string" || rawNonce.length === 0) {
            return null;
        }

        const allowedClientIds = this.getAllowedClientIds();

        if (allowedClientIds.length === 0) {
            console.error("AppleAuthService: APPLE_CLIENT_IDS is not configured, rejecting identity token");
            return null;
        }

        try {
            const { payload } = await jwtVerify(identityToken, this.getKeyResolver(), {
                issuer: APPLE_ISSUER,
                audience: allowedClientIds,
            });

            if (typeof payload.sub !== "string" || payload.sub.length === 0) {
                return null;
            }

            const expectedNonce = createHash("sha256").update(rawNonce).digest("hex");
            if (payload.nonce !== expectedNonce) {
                return null;
            }

            // `jwtVerify` accepts a list when one entry matches; Apple sends a string.
            const audiences = typeof payload.aud === "string" ? [payload.aud] : payload.aud ?? [];
            const clientId = audiences.find((id) => allowedClientIds.includes(id));
            if (clientId === undefined) {
                return null;
            }

            const normalizedEmail = typeof payload.email === "string" ? normalizeEmail(payload.email) : "";
            return {
                ClientId: clientId,
                AppleUserId: payload.sub,
                Email: normalizedEmail.length > 0 ? normalizedEmail : null,
                // Apple encodes these as booleans in newer tokens and as the strings "true"/"false" in older ones.
                EmailVerified: payload.email_verified === true || payload.email_verified === "true",
                IsPrivateEmail: payload.is_private_email === true || payload.is_private_email === "true",
            };
        } catch (error) {
            logServerError("AppleAuthService: identity token verification failed", error);
            return null;
        }
    }

    async exchangeWebAuthorizationCode(
        code: string,
        config: AppleWebOAuthConfig,
    ): Promise<AppleWebTokenPayload> {
        const { payload, refreshToken } = await this.exchangeCode(code, config, config.clientId, {
            redirectURL: config.redirectURL,
            tokenURL: config.tokenURL,
        });

        return {
            sub: payload.sub,
            email: payload.email,
            email_verified: payload.email_verified,
            is_private_email: payload.is_private_email,
            refreshToken,
        };
    }

    async exchangeNativeAuthorizationCode(code: string, identity: VerifiedAppleIdentity): Promise<string | null> {
        const key = appleSigningKeyFromEnv();
        if (key === null) return null;

        try {
            const { payload, refreshToken } = await this.exchangeCode(code, key, identity.ClientId, {
                timeoutMs: NATIVE_EXCHANGE_TIMEOUT_MS,
            });
            // The code arrives beside the identity token, not inside it, so
            // nothing else shows that both came from the same sign-in.
            if (payload.sub !== identity.AppleUserId) {
                console.error("AppleAuthService: authorization code belongs to another Apple user, ignoring it");
                return null;
            }
            return refreshToken;
        } catch (error) {
            logServerError("AppleAuthService: native authorization code exchange failed", error);
            return null;
        }
    }

    private async exchangeCode(
        code: string,
        key: AppleSigningKey,
        clientId: string,
        options: { redirectURL?: string; tokenURL?: string; timeoutMs?: number },
    ): Promise<{ payload: JWTPayload; refreshToken: string | null }> {
        const body = new URLSearchParams({
            client_id: clientId,
            client_secret: await createAppleClientSecret(key, clientId),
            code,
            grant_type: "authorization_code",
        });
        // Only when the authorization request had one, which a native app's doesn't.
        if (options.redirectURL !== undefined) body.set("redirect_uri", options.redirectURL);

        const response = await fetch(options.tokenURL || APPLE_TOKEN_URL, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: body.toString(),
            ...(options.timeoutMs !== undefined ? { signal: AbortSignal.timeout(options.timeoutMs) } : {}),
        });

        const tokenData = await response.json().catch(() => null) as {
            id_token?: unknown;
            refresh_token?: unknown;
            error?: unknown;
        } | null;

        if (!response.ok || tokenData == null || tokenData.error || typeof tokenData.id_token !== "string") {
            throw new AppleRequestError("Apple token exchange", response.status, tokenData?.error);
        }

        const { payload } = await jwtVerify(tokenData.id_token, this.getKeyResolver(), {
            issuer: APPLE_ISSUER,
            audience: clientId,
        });

        const refreshToken = tokenData.refresh_token;
        return {
            payload,
            refreshToken: typeof refreshToken === "string" && refreshToken.length > 0 ? refreshToken : null,
        };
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

    async createFlowToken(
        flow: AppleWebFlow,
        ttlSeconds: number = 60 * 10,
        signingSecret?: string | null,
    ): Promise<string | null> {
        const secret = this.resolveSigningSecret(signingSecret);

        if (!secret) {
            console.error("AppleAuthService: session secret is not configured, cannot mint flow token");
            return null;
        }

        if (flow.State.length === 0) {
            return null;
        }

        if (flow.Intent === "link") {
            if (!Number.isInteger(flow.UserId) || flow.UserId <= 0) {
                return null;
            }
            return await new SignJWT({
                intent: "link",
                state: flow.State,
                sessionKey: flow.SessionKey,
            })
                .setProtectedHeader({ alg: "HS256" })
                .setSubject(String(flow.UserId))
                .setAudience(FLOW_TOKEN_AUDIENCE)
                .setIssuedAt()
                .setExpirationTime(`${ttlSeconds}s`)
                .sign(new TextEncoder().encode(secret));
        }

        return await new SignJWT({
            intent: "signin",
            state: flow.State,
            timezone: flow.Timezone,
        })
            .setProtectedHeader({ alg: "HS256" })
            .setAudience(FLOW_TOKEN_AUDIENCE)
            .setIssuedAt()
            .setExpirationTime(`${ttlSeconds}s`)
            .sign(new TextEncoder().encode(secret));
    }

    async verifyFlowToken(
        token: string,
        expectedState: string,
        signingSecret?: string | null,
    ): Promise<AppleWebFlow | null> {
        const secret = this.resolveSigningSecret(signingSecret);

        if (!secret || expectedState.length === 0) {
            return null;
        }

        try {
            const { payload } = await jwtVerify(token, new TextEncoder().encode(secret), {
                audience: FLOW_TOKEN_AUDIENCE,
            });

            if (payload.state !== expectedState) {
                return null;
            }

            if (payload.intent === "signin") {
                const timezone = typeof payload.timezone === "string" && payload.timezone.length > 0
                    ? payload.timezone
                    : null;
                return {
                    Intent: "signin",
                    State: expectedState,
                    Timezone: timezone,
                };
            }

            if (payload.intent === "link") {
                const userId = Number(payload.sub);
                if (!Number.isInteger(userId) || userId <= 0) return null;
                const sessionKey = typeof payload.sessionKey === "string" && payload.sessionKey.length > 0
                    ? payload.sessionKey
                    : null;
                return {
                    Intent: "link",
                    State: expectedState,
                    UserId: userId,
                    SessionKey: sessionKey,
                };
            }

            return null;
        } catch {
            return null;
        }
    }

    async createPendingLinkToken(
        userId: number,
        identity: AppleIdentity,
        state: string,
        sessionKey: string | null = null,
        signingSecret?: string | null,
        appleToken: SealedAppleToken | null = null,
    ): Promise<string | null> {
        const secret = this.resolveSigningSecret(signingSecret);

        if (!secret) {
            console.error("AppleAuthService: session secret is not configured, cannot mint pending link token");
            return null;
        }

        if (!Number.isInteger(userId) || userId <= 0 || state.length === 0) {
            return null;
        }

        return await new SignJWT({
            state,
            sessionKey,
            appleUserId: identity.AppleUserId,
            email: identity.Email,
            emailVerified: identity.EmailVerified,
            isPrivateEmail: identity.IsPrivateEmail,
            appleClientId: appleToken?.ClientId,
            sealedAppleToken: appleToken?.SealedToken,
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
    ): Promise<ApplePendingLink | null> {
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
            if (typeof payload.state !== "string" || payload.state.length === 0) return null;
            if (typeof payload.appleUserId !== "string" || payload.appleUserId.length === 0) return null;

            const sessionKey = typeof payload.sessionKey === "string" && payload.sessionKey.length > 0
                ? payload.sessionKey
                : null;

            const normalizedEmail = typeof payload.email === "string" ? normalizeEmail(payload.email) : "";
            return {
                UserId: userId,
                State: payload.state,
                SessionKey: sessionKey,
                Identity: {
                    AppleUserId: payload.appleUserId,
                    Email: normalizedEmail.length > 0 ? normalizedEmail : null,
                    EmailVerified: payload.emailVerified === true,
                    IsPrivateEmail: payload.isPrivateEmail === true,
                },
                AppleToken: typeof payload.appleClientId === "string" && typeof payload.sealedAppleToken === "string"
                    ? { ClientId: payload.appleClientId, SealedToken: payload.sealedAppleToken }
                    : null,
            };
        } catch {
            return null;
        }
    }
}
