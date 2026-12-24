import { ActionResult } from "~~/shared/types/view/ActionResult";
import type { NewApiKeyView } from "~~/shared/types/view/NewApiKeyView";
import { readJsonObject } from "~~/server/utils/readJsonObject";

// The second half of connecting a client (the browser extension's sign-in;
// see `IClientAuthorizationService`): the client trades the one-time code the
// approving page gave it, with the PKCE verifier only it holds, for a device
// API key named after it. Unauthenticated by nature — the code and verifier
// are the credential — so it is throttled per address. Browser extensions
// call it cross-origin; `01.extensionCors.ts` answers their preflight.
export default defineEventHandler(async (event) => {
	const limit = await resolve(event, "rateLimitService").consume("clientTokenIp", getClientIp(event));
	if (!limit.Allowed) {
		return new ActionResult<NewApiKeyView | null>(false, "Rate limit exceeded (clientTokenIp)", null);
	}

	const body = await readJsonObject(event);
	const result = await resolve(event, "clientAuthorizationService").exchangeCode(body?.code, body?.codeVerifier);

	return new ActionResult<NewApiKeyView | null>(result.Success, result.Message, result.Key);
});
