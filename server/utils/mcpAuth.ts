import type { H3Event } from "h3";
import { assertNotSuspended } from "~/utils/authorizeRequest";
import type { ApiKeyAuth } from "~/utils/server/repositories/interfaces/IApiKeyRepository";
import { OAUTH_READ_SCOPE, OAUTH_WRITE_SCOPE } from "~/utils/server/services/interfaces/IOAuthService";
import { getOAuthUrls } from "./mcpUrls";

/**
 * Who is calling `/mcp`: an OAuth access token from `/oauth/token`, or an API
 * key for a client that can send a header of its own. Either may come bare or
 * after `Bearer`.
 *
 * Not `authorizeRequest`, for three reasons: a session cookie must never work
 * here (that is what would make a forged browser request possible), OAuth
 * tokens must work here and nowhere else, and every MCP call is a POST, which
 * `authorizeRequest` refuses to a read-only key. Instead the tools that write
 * are left out for one (`createTimeHexMcpServer`).
 */
export async function authenticateMcpRequest(event: H3Event): Promise<{ user: { id: number }; permission: ApiKeyAuth["permission"] }> {
	const credential = (getRequestHeader(event, "authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
	const oauthService = resolve(event, "oauthService");
	const auth = credential === ""
		? null
		: oauthService.isAccessToken(credential)
			? await oauthService.authenticateAccessToken(credential)
			: await resolve(event, "apiKeyService").authenticateApiKey(credential);

	if (auth == null) {
		// What starts the sign-in: the client follows the address to the
		// metadata, and from there to `/oauth/authorize`.
		const parts = [
			...(credential === "" ? [] : [`error="invalid_token"`, `error_description="The token is invalid or has expired"`]),
			`resource_metadata="${getOAuthUrls(event).Issuer}/.well-known/oauth-protected-resource"`,
			`scope="${OAUTH_READ_SCOPE} ${OAUTH_WRITE_SCOPE}"`,
		];
		setResponseHeader(event, "WWW-Authenticate", `Bearer ${parts.join(", ")}`);
		throw createError({ statusCode: 401, statusMessage: "Sign in to TimeHex, or send an API key" });
	}
	assertNotSuspended(auth.suspendedUntil);
	return { user: { id: auth.id }, permission: auth.permission };
}
