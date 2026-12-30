import type {
	OAuthAuthorizationCode,
	OAuthClient,
	OAuthGrant,
	OAuthPermission,
	OAuthToken,
} from "~~/shared/types/repository/OAuth";
import type { ApiKeyAuth } from "./IApiKeyRepository";

/** A token to store. `token` is the token itself; the repository stores its digest. */
export type NewOAuthToken = Pick<OAuthToken, "kind" | "expires_at"> & { token: string };

/** A grant with the name its client registered under. */
export type OAuthGrantWithClient = OAuthGrant & { client_name: string };

/** A refresh token with the grant it belongs to. */
export type OAuthRefreshTokenRow = OAuthToken & { oauth_client_id: number; permission: OAuthPermission };

/**
 * The OAuth tables behind `/mcp`. Methods take codes and tokens themselves;
 * the repository stores and looks up their `hashOneTimeToken` digests.
 */
export interface IOAuthRepository {

	insertClient(client: Omit<OAuthClient, "id">): Promise<void>;

	getClientByClientId(clientId: string): Promise<OAuthClient | null>;

	touchClient(id: number, now: number): Promise<void>;

	/** Drops clients last used before `cutoff` that no account is connected through. */
	deleteUnusedClients(cutoff: number): Promise<void>;

	insertCode(code: Omit<OAuthAuthorizationCode, "id">): Promise<void>;

	/** Deletes the code and returns it, in one statement, so it is used at most once. */
	consumeCode(code: string): Promise<OAuthAuthorizationCode | null>;

	deleteExpiredCodes(now: number): Promise<void>;

	/**
	 * Connects the client to the account, or updates the connection it already
	 * has, only while the account is still at `sessionVersion`; see
	 * `IApiKeyRepository.createApiKey` for the locking that makes this safe
	 * against a password reset. Returns the grant's id, or null when refused.
	 */
	upsertGrant(grant: Omit<OAuthGrant, "id">, sessionVersion: number): Promise<number | null>;

	touchGrant(grantId: number, now: number): Promise<void>;

	getGrantsByUserId(userId: number): Promise<OAuthGrantWithClient[]>;

	deleteGrant(grantId: number, userId: number): Promise<boolean>;

	/** Deletes a grant whose refresh token was replayed. */
	deleteGrantById(grantId: number): Promise<void>;

	/** Every grant (with its tokens) and every unused code of the account. */
	deleteAllByUserId(userId: number): Promise<void>;

	insertTokens(grantId: number, tokens: NewOAuthToken[]): Promise<void>;

	deleteTokensByGrantId(grantId: number): Promise<void>;

	deleteExpiredTokens(now: number): Promise<void>;

	/** The refresh token's row, locked until the transaction ends. */
	getRefreshTokenForUpdate(token: string): Promise<OAuthRefreshTokenRow | null>;

	markTokenUsed(tokenId: number, now: number): Promise<void>;

	/** The account and permission behind an unexpired access token, in the shape an API key resolves to. */
	getAuthByAccessToken(token: string, now: number): Promise<ApiKeyAuth | null>;
}
