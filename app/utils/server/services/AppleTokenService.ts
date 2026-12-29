import { logServerError } from "~~/shared/server/errorLog";
import type { AppleRefreshToken } from "~~/shared/types/repository/AppleRefreshToken";
import type { IAppleTokenService } from "./interfaces/IAppleTokenService";
import type { SealedAppleToken } from "./interfaces/IAppleAuthService";
import type { IAppleRefreshTokenRepository } from "../repositories/interfaces/IAppleRefreshTokenRepository";
import type { IUserRepository } from "../repositories/interfaces/IUserRepository";
import type { ITransactionManager } from "../interfaces/ITransactionManager";
import type { AppleSigningKey } from "../appleClient";
import { AppleRequestError, appleSigningKeyFromEnv, createAppleClientSecret } from "../appleClient";
import { openSecret, sealSecret } from "../sealedSecret";

const APPLE_REVOKE_URL = "https://appleid.apple.com/auth/revoke";
const SEAL_PURPOSE = "apple-refresh-token";
// Someone is waiting for their account to be deleted, so two short tries.
const REVOKE_TIMEOUT_MS = 5_000;
const REVOKE_ATTEMPTS = 2;

interface AppleTokenServiceDependencies {
  appleRefreshTokenRepository: IAppleRefreshTokenRepository;
  userRepository: IUserRepository;
  transactionManager: ITransactionManager;
}

export class AppleTokenService implements IAppleTokenService {

    private appleRefreshTokenRepository: IAppleRefreshTokenRepository;
    private userRepository: IUserRepository;
    private transactionManager: ITransactionManager;

    constructor({ appleRefreshTokenRepository, userRepository, transactionManager }: AppleTokenServiceDependencies) {
        this.appleRefreshTokenRepository = appleRefreshTokenRepository;
        this.userRepository = userRepository;
        this.transactionManager = transactionManager;
    }

    sealToken(clientId: string, refreshToken: string | null | undefined): SealedAppleToken | null {
        if (refreshToken == null || refreshToken.length === 0) return null;
        const sealed = sealSecret(refreshToken, SEAL_PURPOSE);
        return sealed === null ? null : { ClientId: clientId, SealedToken: sealed };
    }

    async saveToken(userId: number, appleUserId: string, token: SealedAppleToken | null): Promise<void> {
        if (token === null) return;

        try {
            await this.transactionManager.run(async () => {
                // An unlink, a password reset or a deletion may have finished
                // since the sign-in was decided. Each holds this lock while it
                // clears the tokens, so this either sees its result or is
                // cleared by it.
                await this.userRepository.lockUserAuthTokens(userId);
                const user = await this.userRepository.getUserById(userId);
                if (user?.apple_id !== appleUserId) return;

                await this.appleRefreshTokenRepository.upsertToken({
                    user_id: userId,
                    client_id: token.ClientId,
                    sealed_token: token.SealedToken,
                });
            });
        } catch (error) {
            logServerError("AppleTokenService: saving the Apple refresh token failed", error);
        }
    }

    async takeTokens(userId: number): Promise<AppleRefreshToken[]> {
        return await this.appleRefreshTokenRepository.takeTokensByUserId(userId);
    }

    async revokeTokens(tokens: AppleRefreshToken[]): Promise<boolean> {
        if (tokens.length === 0) return false;

        const key = appleSigningKeyFromEnv();
        if (key === null) {
            console.warn("AppleTokenService: no Apple signing key is configured (NUXT_OAUTH_APPLE_TEAM_ID, _KEY_ID, _PRIVATE_KEY), so a stored token could not be revoked");
            return false;
        }

        const revoked = await Promise.all(tokens.map((token) => this.revokeToken(token, key)));
        return revoked.every(Boolean);
    }

    private async revokeToken(token: AppleRefreshToken, key: AppleSigningKey): Promise<boolean> {
        try {
            const refreshToken = openSecret(token.sealed_token, SEAL_PURPOSE);
            if (refreshToken === null) {
                console.warn("AppleTokenService: a stored Apple token could not be decrypted (was NUXT_SESSION_PASSWORD changed?), so it was not revoked");
                return false;
            }

            const body = new URLSearchParams({
                client_id: token.client_id,
                client_secret: await createAppleClientSecret(key, token.client_id),
                token: refreshToken,
                token_type_hint: "refresh_token",
            }).toString();

            for (let attempt = 1; ; attempt++) {
                try {
                    await this.postRevocation(body);
                    return true;
                } catch (error) {
                    // A 4xx is Apple's answer and will not change; anything
                    // else (a 5xx, a timeout, no network) may.
                    const refused = error instanceof AppleRequestError && error.status < 500;
                    if (refused || attempt >= REVOKE_ATTEMPTS) throw error;
                }
            }
        } catch (error) {
            logServerError("AppleTokenService: revoking an Apple token failed", error);
            return false;
        }
    }

    /**
     * Apple also answers 200 for a token it does not know or has already
     * invalidated, whatever the client secret (seen 2026-12-28), so a 200 is
     * no proof that the signing key is right. The stored token is: it exists
     * only because an exchange signed with that key succeeded.
     */
    private async postRevocation(body: string): Promise<void> {
        const response = await fetch(APPLE_REVOKE_URL, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body,
            signal: AbortSignal.timeout(REVOKE_TIMEOUT_MS),
        });
        if (response.ok) return;

        const answer = await response.json().catch(() => null) as { error?: unknown } | null;
        throw new AppleRequestError("Apple token revocation", response.status, answer?.error);
    }
}
