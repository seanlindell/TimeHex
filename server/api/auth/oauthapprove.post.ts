import { assertAccountActive, sessionVersionOf } from "~/utils/authorizeRequest";
import { readJsonObject } from "~~/server/utils/readJsonObject";
import { ActionResult } from "~~/shared/types/view/ActionResult";
import { parsePlainObject } from "~~/shared/utils/inputValidation";

// The approval on `/oauth/authorize`. Session-only, like `clientauthorize`: an
// API key must not be able to hand out further access.
export default defineEventHandler(async (event) => {
	const session = await requireUserSession(event);
	await assertAccountActive(event, session);

	const limit = await resolve(event, "rateLimitService").consume("clientAuthorize", String(session.user.id));
	if (!limit.Allowed) {
		return new ActionResult<string | null>(false, "Too many connections in a short time. Try again in an hour.", null);
	}

	const body = await readJsonObject(event);
	const query = parsePlainObject(body?.query);
	const permission = body?.permission;
	if (query == null || (permission !== "read_only" && permission !== "edit")) {
		return new ActionResult<string | null>(false, "The request is incomplete. Start again from the app.", null);
	}

	const url = await resolve(event, "oauthService").approve(
		session.user.id,
		sessionVersionOf(session),
		query,
		permission,
		getOAuthUrls(event),
	);
	return new ActionResult<string | null>(
		url != null,
		url != null ? "App approved" : "This request is no longer valid. Start again from the app.",
		url,
	);
});
