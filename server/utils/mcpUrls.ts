import type { H3Event } from "h3";
import type { OAuthUrls } from "~/utils/server/services/interfaces/IOAuthService";
import { withServerBaseUrl } from "./appBaseUrl";

/**
 * This server's addresses as the client reached them. Clients compare the
 * resource with the address they were given, so it follows the request rather
 * than `APP_URL`, which a self-hosted instance may not have set and which
 * names only one of the addresses it answers on. `X-Forwarded-Host` and
 * `-Proto` are believed from anyone: a caller that invents them only
 * misdirects itself, since these responses are never cached.
 */
export function getOAuthUrls(event: H3Event): OAuthUrls {
	const { origin } = getRequestURL(event, { xForwardedHost: true, xForwardedProto: true });
	const issuer = `${origin}${withServerBaseUrl(event, "/").replace(/\/$/, "")}`;
	return { Issuer: issuer, Resource: `${issuer}/mcp` };
}
