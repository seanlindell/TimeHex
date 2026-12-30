import type { H3Event } from "h3";
import { OAUTH_SCOPES } from "~/utils/server/services/interfaces/IOAuthService";
import { getOAuthUrls } from "./mcpUrls";

/** RFC 9728: which authorization server gives out tokens for `/mcp`. */
export function protectedResourceMetadata(event: H3Event) {
	setResponseHeader(event, "Cache-Control", "no-store");
	const { Issuer, Resource } = getOAuthUrls(event);
	return {
		resource: Resource,
		resource_name: "TimeHex",
		authorization_servers: [Issuer],
		scopes_supported: [...OAUTH_SCOPES],
		bearer_methods_supported: ["header"],
	};
}

/** RFC 8414: how to get one. */
export function authorizationServerMetadata(event: H3Event) {
	setResponseHeader(event, "Cache-Control", "no-store");
	const { Issuer } = getOAuthUrls(event);
	return {
		issuer: Issuer,
		authorization_endpoint: `${Issuer}/oauth/authorize`,
		token_endpoint: `${Issuer}/oauth/token`,
		registration_endpoint: `${Issuer}/oauth/register`,
		scopes_supported: [...OAUTH_SCOPES],
		response_types_supported: ["code"],
		response_modes_supported: ["query"],
		grant_types_supported: ["authorization_code", "refresh_token"],
		token_endpoint_auth_methods_supported: ["none"],
		code_challenge_methods_supported: ["S256"],
		authorization_response_iss_parameter_supported: true,
	};
}
