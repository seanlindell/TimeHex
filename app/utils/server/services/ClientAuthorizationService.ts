import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { IClientAuthorizationCodeRepository } from "../repositories/interfaces/IClientAuthorizationCodeRepository";
import type { IUserRepository } from "../repositories/interfaces/IUserRepository";
import type { ITransactionManager } from "../interfaces/ITransactionManager";
import { CredentialSupersededError, type IApiKeyService } from "./interfaces/IApiKeyService";
import {
    CLIENT_AUTHORIZATION_CODE_LIFETIME_MS,
    type ClientAuthorizeResult,
    type ClientTokenResult,
    type IClientAuthorizationService,
} from "./interfaces/IClientAuthorizationService";
import { parseApiKeyName } from "~~/shared/utils/inputValidation";

interface ClientAuthorizationServiceDependencies {
    clientAuthorizationCodeRepository: IClientAuthorizationCodeRepository;
    userRepository: IUserRepository;
    apiKeyService: IApiKeyService;
    transactionManager: ITransactionManager;
}

/** base64url of a SHA-256 digest: 43 characters, no padding (RFC 7636 §4.2). */
const S256_CHALLENGE = /^[A-Za-z0-9_-]{43}$/;
/** RFC 7636 §4.1: 43–128 unreserved characters. */
const CODE_VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/;
/** What `authorizeClient` hands out: 32 random bytes in base64url. */
const CODE = /^[A-Za-z0-9_-]{43}$/;

export function s256Challenge(verifier: string): string {
    return createHash("sha256").update(verifier, "ascii").digest("base64url");
}

export class ClientAuthorizationService implements IClientAuthorizationService {

    private clientAuthorizationCodeRepository: IClientAuthorizationCodeRepository;
    private userRepository: IUserRepository;
    private apiKeyService: IApiKeyService;
    private transactionManager: ITransactionManager;

    constructor({ clientAuthorizationCodeRepository, userRepository, apiKeyService, transactionManager }: ClientAuthorizationServiceDependencies) {
        this.clientAuthorizationCodeRepository = clientAuthorizationCodeRepository;
        this.userRepository = userRepository;
        this.apiKeyService = apiKeyService;
        this.transactionManager = transactionManager;
    }

    async authorizeClient(userId: number, sessionVersion: number, codeChallenge: unknown, clientName: unknown): Promise<ClientAuthorizeResult> {
        if (typeof codeChallenge !== "string" || !S256_CHALLENGE.test(codeChallenge)) {
            return { Success: false, Message: "codeChallenge must be an S256 PKCE challenge", Authorization: null };
        }
        const name = parseApiKeyName(clientName);
        if (name == null) {
            return { Success: false, Message: "clientName must contain 1–255 characters", Authorization: null };
        }

        const now = Date.now();
        const code = randomBytes(32).toString("base64url");
        const expiresAt = now + CLIENT_AUTHORIZATION_CODE_LIFETIME_MS;

        await this.transactionManager.run(async () => {
            // The lock account deletion holds while it clears the token tables,
            // so a code cannot be inserted behind it and block the user row's
            // delete on its foreign key.
            await this.userRepository.lockUserAuthTokens(userId);
            // Expired codes are useless, so each new one sweeps them; the table
            // never holds more than a few minutes of approvals.
            await this.clientAuthorizationCodeRepository.deleteExpiredCodes(now);
            await this.clientAuthorizationCodeRepository.insertCode({
                user_id: userId,
                code,
                code_challenge: codeChallenge,
                client_name: name,
                session_version: sessionVersion,
                expires_at: expiresAt,
            });
        });

        return { Success: true, Message: "Client approved", Authorization: { Code: code, ExpiresAt: expiresAt } };
    }

    async exchangeCode(code: unknown, codeVerifier: unknown): Promise<ClientTokenResult> {
        const refused: ClientTokenResult = {
            Success: false,
            Message: "This sign-in link has expired or was already used. Start again from the app or extension.",
            Key: null,
        };

        if (typeof code !== "string" || !CODE.test(code) || typeof codeVerifier !== "string" || !CODE_VERIFIER.test(codeVerifier)) {
            return refused;
        }

        // Consumed before the verifier is checked, so a code is spent by the
        // first attempt whether or not it carries the right verifier: nobody
        // gets a second guess at it.
        const row = await this.clientAuthorizationCodeRepository.consumeCode(code);
        if (row == null || row.expires_at <= Date.now()) return refused;

        const expected = Buffer.from(row.code_challenge, "ascii");
        const actual = Buffer.from(s256Challenge(codeVerifier), "ascii");
        if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return refused;

        try {
            const key = await this.apiKeyService.createApiKey(row.user_id, row.client_name, "edit", row.session_version);
            if (key == null) return refused;
            return { Success: true, Message: "Client connected", Key: key };
        } catch (error) {
            // The account's sign-ins were ended (a password reset or change)
            // after the approval: the approval goes with them.
            if (error instanceof CredentialSupersededError) return refused;
            throw error;
        }
    }
}
