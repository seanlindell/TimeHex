import type { OAuthPermission } from "~~/shared/types/repository/OAuth";
import type { ConnectedAppView, OAuthRequestView } from "~~/shared/types/view/OAuthViews";
import type { ApiKeyAuth } from "../../repositories/interfaces/IApiKeyRepository";

/** An approved app must trade its code within this time. */
export const OAUTH_CODE_LIFETIME_MS = 5 * 60 * 1000;
export const OAUTH_ACCESS_TOKEN_LIFETIME_MS = 60 * 60 * 1000;
/** Renewed on every refresh, so only an app unused this long has to be connected again. */
export const OAUTH_REFRESH_TOKEN_LIFETIME_MS = 90 * 24 * 60 * 60 * 1000;
/**
 * How long a traded refresh token may be traded again. A client whose answer
 * was lost, or two of its processes refreshing at once, is not a thief.
 */
export const OAUTH_REFRESH_REUSE_GRACE_MS = 2 * 60 * 1000;
/** A registration nobody is connected through is dropped after this long unused. */
export const OAUTH_UNUSED_CLIENT_LIFETIME_MS = 90 * 24 * 60 * 60 * 1000;

export const OAUTH_READ_SCOPE = "timehex.read";
export const OAUTH_WRITE_SCOPE = "timehex.write";
/** What the metadata advertises. `offline_access` is how some clients ask for a refresh token; every client gets one. */
export const OAUTH_SCOPES = [OAUTH_READ_SCOPE, OAUTH_WRITE_SCOPE, "offline_access"] as const;

/** This server's OAuth identity, as the request reached it (`server/utils/mcpUrls.ts`). */
export type OAuthUrls = {
	Issuer: string;
	/** The protected resource: the `/mcp` address. */
	Resource: string;
};

/** An OAuth error (RFC 6749 §5.2, RFC 7591 §3.2.2), for the body of a 400. */
export type OAuthError = { error: string; error_description: string };

export type OAuthClientRegistration = {
	client_id: string;
	client_id_issued_at: number;
	client_name: string;
	redirect_uris: string[];
	grant_types: string[];
	response_types: string[];
	token_endpoint_auth_method: "none";
};

export type OAuthTokenResponse = {
	access_token: string;
	token_type: "Bearer";
	expires_in: number;
	refresh_token: string;
	scope: string;
};

/**
 * What to do with an authorization request. `refuse`: tell the person, on our
 * own page, because the client or its address cannot be trusted. `redirect`:
 * send the client an error at its registered address.
 */
export type OAuthRequestCheck =
	| { Outcome: "ask"; Request: OAuthRequestView }
	| { Outcome: "redirect"; Url: string }
	| { Outcome: "refuse"; Message: string };

/**
 * The OAuth 2.1 authorization server for `/mcp`, so assistants that cannot be
 * given an API key (ChatGPT) can still connect: authorization code with PKCE,
 * public clients that register themselves, one-hour access tokens and rotating
 * refresh tokens. The tokens open `/mcp` and nothing else; `authorizeRequest`
 * does not know them, so a connected app cannot reach account settings.
 */
export interface IOAuthService {
	registerClient(body: unknown): Promise<{ Client: OAuthClientRegistration; Error: null } | { Client: null; Error: OAuthError }>;

	/** Checks the query `/oauth/authorize` was opened with. */
	checkRequest(query: Record<string, unknown>, urls: OAuthUrls): Promise<OAuthRequestCheck>;

	/** The person approved: returns the address to send the browser to, or null when the request no longer checks out. */
	approve(userId: number, sessionVersion: number, query: Record<string, unknown>, permission: OAuthPermission, urls: OAuthUrls): Promise<string | null>;

	/** The token endpoint, for both grant types. */
	issueTokens(form: Record<string, unknown>, urls: OAuthUrls): Promise<{ Tokens: OAuthTokenResponse; Error: null } | { Tokens: null; Error: OAuthError }>;

	/** Whether a credential is one of ours to look up, rather than an API key. */
	isAccessToken(credential: string): boolean;

	authenticateAccessToken(token: string): Promise<ApiKeyAuth | null>;

	getConnectedApps(userId: number): Promise<ConnectedAppView[]>;

	/** Ends the connection: its tokens stop working at once. */
	disconnectApp(userId: number, grantId: number): Promise<boolean>;
}
