import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { OAuthClient, OAuthPermission } from "~~/shared/types/repository/OAuth";
import type { ConnectedAppView } from "~~/shared/types/view/OAuthViews";
import { parseApiKeyName, parsePlainObject, parsePositiveInt32 } from "~~/shared/utils/inputValidation";
import { isAllowedRedirectUri, matchesRegisteredRedirect, redirectDestination } from "~~/shared/utils/oauthRedirect";
import type { ITransactionManager } from "../interfaces/ITransactionManager";
import type { ApiKeyAuth } from "../repositories/interfaces/IApiKeyRepository";
import type { IOAuthRepository } from "../repositories/interfaces/IOAuthRepository";
import type { IUserRepository } from "../repositories/interfaces/IUserRepository";
import {
	OAUTH_ACCESS_TOKEN_LIFETIME_MS,
	OAUTH_CODE_LIFETIME_MS,
	OAUTH_READ_SCOPE,
	OAUTH_REFRESH_REUSE_GRACE_MS,
	OAUTH_REFRESH_TOKEN_LIFETIME_MS,
	OAUTH_UNUSED_CLIENT_LIFETIME_MS,
	OAUTH_WRITE_SCOPE,
	type IOAuthService,
	type OAuthClientRegistration,
	type OAuthError,
	type OAuthRequestCheck,
	type OAuthTokenResponse,
	type OAuthUrls,
} from "./interfaces/IOAuthService";

interface OAuthServiceDependencies {
	oauthRepository: IOAuthRepository;
	userRepository: IUserRepository;
	transactionManager: ITransactionManager;
}

/** base64url of a SHA-256 digest: 43 characters, no padding (RFC 7636 §4.2). */
const S256_CHALLENGE = /^[A-Za-z0-9_-]{43}$/;
/** RFC 7636 §4.1: 43–128 unreserved characters. */
const CODE_VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/;
const ACCESS_TOKEN_PREFIX = "thx_at_";
const REFRESH_TOKEN_PREFIX = "thx_rt_";
const MAX_REDIRECT_URIS = 10;
const MAX_STATE_LENGTH = 4096;

function randomToken(): string {
	return randomBytes(32).toString("base64url");
}

function failure(error: string, description: string): { Tokens: null; Error: OAuthError } {
	return { Tokens: null, Error: { error, error_description: description } };
}

/** `url` with `parameters` added to whatever query it already has. */
function withParameters(url: string, parameters: Record<string, string | undefined>): string {
	const result = new URL(url);
	for (const [name, value] of Object.entries(parameters)) {
		if (value !== undefined) result.searchParams.set(name, value);
	}
	return result.href;
}

/**
 * RFC 8707: a client that names the resource it wants a token for has to name
 * this one. Older clients name none. The bare server address is accepted too,
 * since the token opens the same one thing either way.
 */
function isOurResource(resource: unknown, urls: OAuthUrls): boolean {
	if (resource === undefined) return true;
	if (typeof resource !== "string") return false;
	const named = resource.replace(/\/+$/, "");
	return named === urls.Resource || named === urls.Issuer;
}

type CheckedRequest = {
	client: OAuthClient;
	redirectUri: string;
	codeChallenge: string;
	state: string | undefined;
	canRequestEdit: boolean;
};

export class OAuthService implements IOAuthService {

	private oauthRepository: IOAuthRepository;
	private userRepository: IUserRepository;
	private transactionManager: ITransactionManager;

	constructor({ oauthRepository, userRepository, transactionManager }: OAuthServiceDependencies) {
		this.oauthRepository = oauthRepository;
		this.userRepository = userRepository;
		this.transactionManager = transactionManager;
	}

	async registerClient(body: unknown): Promise<{ Client: OAuthClientRegistration; Error: null } | { Client: null; Error: OAuthError }> {
		const refuse = (error: string, error_description: string) => ({ Client: null, Error: { error, error_description } });
		const metadata = parsePlainObject(body);
		if (metadata == null) return refuse("invalid_client_metadata", "Send a JSON object");

		const uris = metadata.redirect_uris;
		if (!Array.isArray(uris) || uris.length === 0 || uris.length > MAX_REDIRECT_URIS) {
			return refuse("invalid_redirect_uri", `redirect_uris must list 1 to ${MAX_REDIRECT_URIS} addresses`);
		}
		if (!uris.every(isAllowedRedirectUri)) {
			return refuse("invalid_redirect_uri", "Each redirect URI must be https, http on a loopback address, or an app's own scheme");
		}
		const name = metadata.client_name === undefined ? "Unnamed app" : parseApiKeyName(metadata.client_name);
		if (name == null) return refuse("invalid_client_metadata", "client_name must contain 1 to 255 characters");

		const now = Date.now();
		// Anyone may register, so each registration sweeps the abandoned ones.
		await this.oauthRepository.deleteUnusedClients(now - OAUTH_UNUSED_CLIENT_LIFETIME_MS);
		const clientId = randomToken();
		await this.oauthRepository.insertClient({ client_id: clientId, name, redirect_uris: uris, created_at: now, last_used_at: now });

		// Whatever method the client asked for, it gets none: PKCE is what
		// protects the code, and a secret from open registration proves nothing.
		return {
			Client: {
				client_id: clientId,
				client_id_issued_at: Math.floor(now / 1000),
				client_name: name,
				redirect_uris: uris,
				grant_types: ["authorization_code", "refresh_token"],
				response_types: ["code"],
				token_endpoint_auth_method: "none",
			},
			Error: null,
		};
	}

	/** Shared by the approving page's first look and the approval itself, so neither trusts the other. */
	private async check(query: Record<string, unknown>, urls: OAuthUrls): Promise<CheckedRequest | Exclude<OAuthRequestCheck, { Outcome: "ask" }>> {
		const clientId = query.client_id;
		const client = typeof clientId === "string" && clientId.length <= 64
			? await this.oauthRepository.getClientByClientId(clientId)
			: null;
		if (client == null) {
			return { Outcome: "refuse", Message: "TimeHex doesn't recognize this app. Remove TimeHex from the app, then add it again." };
		}
		const redirectUri = query.redirect_uri;
		if (typeof redirectUri !== "string" || !matchesRegisteredRedirect(redirectUri, client.redirect_uris)) {
			return { Outcome: "refuse", Message: "This app asked to send you to an address it didn't register. Remove TimeHex from the app, then add it again." };
		}

		const state = typeof query.state === "string" && query.state.length <= MAX_STATE_LENGTH ? query.state : undefined;
		const refuse = (error: string, error_description: string) => ({
			Outcome: "redirect" as const,
			Url: withParameters(redirectUri, { error, error_description, state, iss: urls.Issuer }),
		});
		if (query.state !== undefined && state === undefined) return refuse("invalid_request", "state is invalid");
		if (query.response_type !== "code") return refuse("unsupported_response_type", "response_type must be code");
		if (query.code_challenge_method !== "S256" || typeof query.code_challenge !== "string" || !S256_CHALLENGE.test(query.code_challenge)) {
			return refuse("invalid_request", "An S256 PKCE code_challenge is required");
		}
		if (!isOurResource(query.resource, urls)) return refuse("invalid_target", `resource must be ${urls.Resource}`);

		// Unknown scopes are ignored. A client that asked for reading and
		// nothing more is not offered more.
		const scopes = typeof query.scope === "string" ? query.scope.split(" ") : [];
		return {
			client,
			redirectUri,
			codeChallenge: query.code_challenge,
			state,
			canRequestEdit: scopes.includes(OAUTH_WRITE_SCOPE) || !scopes.includes(OAUTH_READ_SCOPE),
		};
	}

	async checkRequest(query: Record<string, unknown>, urls: OAuthUrls): Promise<OAuthRequestCheck> {
		const checked = await this.check(query, urls);
		if ("Outcome" in checked) return checked;
		return {
			Outcome: "ask",
			Request: {
				ClientName: checked.client.name,
				Destination: redirectDestination(checked.redirectUri),
				CanRequestEdit: checked.canRequestEdit,
				CancelUrl: withParameters(checked.redirectUri, {
					error: "access_denied",
					error_description: "The request was declined",
					state: checked.state,
					iss: urls.Issuer,
				}),
			},
		};
	}

	async approve(userId: number, sessionVersion: number, query: Record<string, unknown>, permission: OAuthPermission, urls: OAuthUrls): Promise<string | null> {
		const checked = await this.check(query, urls);
		if ("Outcome" in checked) return null;
		if (permission === "edit" && !checked.canRequestEdit) return null;

		const now = Date.now();
		const code = randomToken();
		await this.transactionManager.run(async () => {
			// As in ClientAuthorizationService: the lock account deletion holds
			// while it clears the token tables.
			await this.userRepository.lockUserAuthTokens(userId);
			await this.oauthRepository.deleteExpiredCodes(now);
			await this.oauthRepository.touchClient(checked.client.id, now);
			await this.oauthRepository.insertCode({
				user_id: userId,
				oauth_client_id: checked.client.id,
				code,
				code_challenge: checked.codeChallenge,
				redirect_uri: checked.redirectUri,
				permission,
				session_version: sessionVersion,
				expires_at: now + OAUTH_CODE_LIFETIME_MS,
			});
		});
		return withParameters(checked.redirectUri, { code, state: checked.state, iss: urls.Issuer });
	}

	async issueTokens(form: Record<string, unknown>, urls: OAuthUrls): Promise<{ Tokens: OAuthTokenResponse; Error: null } | { Tokens: null; Error: OAuthError }> {
		if (!isOurResource(form.resource, urls)) return failure("invalid_target", `resource must be ${urls.Resource}`);
		if (form.grant_type !== "authorization_code" && form.grant_type !== "refresh_token") {
			return failure("unsupported_grant_type", "grant_type must be authorization_code or refresh_token");
		}
		const client = typeof form.client_id === "string" && form.client_id.length <= 64
			? await this.oauthRepository.getClientByClientId(form.client_id)
			: null;
		if (client == null) return failure("invalid_client", "Unknown client_id. Register again");

		return form.grant_type === "authorization_code"
			? await this.exchangeCode(client, form)
			: await this.refresh(client, form.refresh_token);
	}

	private async exchangeCode(client: OAuthClient, form: Record<string, unknown>) {
		const refused = failure("invalid_grant", "The code is invalid, expired or already used");
		const { code, code_verifier: verifier } = form;
		if (typeof code !== "string" || typeof verifier !== "string" || !CODE_VERIFIER.test(verifier)) return refused;

		// Spent by the first attempt, whether or not the rest of it is right:
		// nobody gets a second guess at a verifier.
		const row = await this.oauthRepository.consumeCode(code);
		const now = Date.now();
		if (row == null || row.expires_at <= now || row.oauth_client_id !== client.id || row.redirect_uri !== form.redirect_uri) return refused;

		const expected = Buffer.from(row.code_challenge, "ascii");
		const actual = Buffer.from(createHash("sha256").update(verifier, "ascii").digest("base64url"), "ascii");
		if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return refused;

		return await this.transactionManager.run(async () => {
			const grantId = await this.oauthRepository.upsertGrant({
				user_id: row.user_id,
				oauth_client_id: client.id,
				permission: row.permission,
				created_at: now,
				last_used_at: now,
			}, row.session_version);
			// The account's sign-ins were ended after the approval, which goes with them.
			if (grantId == null) return refused;
			// Connecting an app again replaces its old connection.
			await this.oauthRepository.deleteTokensByGrantId(grantId);
			return await this.newTokens(grantId, row.permission, now);
		});
	}

	private async refresh(client: OAuthClient, refreshToken: unknown) {
		const refused = failure("invalid_grant", "The refresh token is invalid, expired or revoked. Connect again");
		if (typeof refreshToken !== "string" || !refreshToken.startsWith(REFRESH_TOKEN_PREFIX)) return refused;

		return await this.transactionManager.run(async () => {
			const now = Date.now();
			const row = await this.oauthRepository.getRefreshTokenForUpdate(refreshToken);
			if (row == null || row.expires_at <= now || row.oauth_client_id !== client.id) return refused;

			if (row.used_at != null && now - row.used_at > OAUTH_REFRESH_REUSE_GRACE_MS) {
				// Two holders of one token: the app and somebody else. Which is
				// which cannot be told, so the connection ends for both.
				await this.oauthRepository.deleteGrantById(row.oauth_grant_id);
				return refused;
			}
			if (row.used_at == null) await this.oauthRepository.markTokenUsed(row.id, now);
			await this.oauthRepository.deleteExpiredTokens(now);
			await this.oauthRepository.touchGrant(row.oauth_grant_id, now);
			return await this.newTokens(row.oauth_grant_id, row.permission, now);
		});
	}

	private async newTokens(grantId: number, permission: OAuthPermission, now: number): Promise<{ Tokens: OAuthTokenResponse; Error: null }> {
		const accessToken = ACCESS_TOKEN_PREFIX + randomToken();
		const refreshToken = REFRESH_TOKEN_PREFIX + randomToken();
		await this.oauthRepository.insertTokens(grantId, [
			{ token: accessToken, kind: "access", expires_at: now + OAUTH_ACCESS_TOKEN_LIFETIME_MS },
			{ token: refreshToken, kind: "refresh", expires_at: now + OAUTH_REFRESH_TOKEN_LIFETIME_MS },
		]);
		return {
			Tokens: {
				access_token: accessToken,
				token_type: "Bearer",
				expires_in: OAUTH_ACCESS_TOKEN_LIFETIME_MS / 1000,
				refresh_token: refreshToken,
				scope: permission === "edit" ? `${OAUTH_READ_SCOPE} ${OAUTH_WRITE_SCOPE}` : OAUTH_READ_SCOPE,
			},
			Error: null,
		};
	}

	isAccessToken(credential: string): boolean {
		return credential.startsWith(ACCESS_TOKEN_PREFIX);
	}

	async authenticateAccessToken(token: string): Promise<ApiKeyAuth | null> {
		if (!this.isAccessToken(token)) return null;
		return await this.oauthRepository.getAuthByAccessToken(token, Date.now());
	}

	async getConnectedApps(userId: number): Promise<ConnectedAppView[]> {
		const grants = await this.oauthRepository.getGrantsByUserId(userId);
		return grants.map((grant) => ({
			Id: grant.id,
			Name: grant.client_name,
			Permission: grant.permission,
			CreatedAt: grant.created_at,
			LastUsedAt: grant.last_used_at,
		}));
	}

	async disconnectApp(userId: number, grantId: number): Promise<boolean> {
		if (parsePositiveInt32(grantId) == null) return false;
		return await this.oauthRepository.deleteGrant(grantId, userId);
	}
}
