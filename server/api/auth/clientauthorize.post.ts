import { assertAccountActive, sessionVersionOf } from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";
import type { ClientAuthorizationView } from "~~/shared/types/view/ClientAuthorizationView";
import { readJsonObject } from "~~/server/utils/readJsonObject";

// The approve button on `/connect` (the browser extension's sign-in; see
// `IClientAuthorizationService`). Session-only on purpose, like
// `user/newApiKey`: an approval mints a key, and a leaked API key must not be
// able to mint more. That bypasses `authorizeRequest`, so the session gate
// (deleted account, ended session, suspension) is applied by hand.
export default defineEventHandler(async (event) => {
	const session = await requireUserSession(event);
	await assertAccountActive(event, session);
	const { user } = session;

	const limit = await resolve(event, "rateLimitService").consume("clientAuthorize", String(user.id));
	if (!limit.Allowed) {
		return new ActionResult<ClientAuthorizationView | null>(false, "Rate limit exceeded (clientAuthorize)", null);
	}

	const body = await readJsonObject(event);
	const result = await resolve(event, "clientAuthorizationService").authorizeClient(
		user.id,
		sessionVersionOf(session),
		body?.codeChallenge,
		body?.clientName,
	);

	return new ActionResult<ClientAuthorizationView | null>(result.Success, result.Message, result.Authorization);
});
