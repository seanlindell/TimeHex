import type { ApiKey } from "./ApiKey";

export type OAuthPermission = ApiKey["permission"];

export type OAuthClient = {
	id: number;
	client_id: string;
	name: string;
	redirect_uris: string[];
	created_at: number;
	last_used_at: number;
};

export type OAuthAuthorizationCode = {
	id: number;
	user_id: number;
	oauth_client_id: number;
	/** `hashOneTimeToken` digest of the code; the repository hashes at its boundary. */
	code: string;
	code_challenge: string;
	redirect_uri: string;
	permission: OAuthPermission;
	session_version: number;
	expires_at: number;
};

export type OAuthGrant = {
	id: number;
	user_id: number;
	oauth_client_id: number;
	permission: OAuthPermission;
	created_at: number;
	last_used_at: number;
};

export type OAuthToken = {
	id: number;
	oauth_grant_id: number;
	kind: "access" | "refresh";
	/** `hashOneTimeToken` digest of the token; the repository hashes at its boundary. */
	token_hash: string;
	expires_at: number;
	used_at: number | null;
};
