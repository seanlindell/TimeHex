import { ActionResult } from "~~/shared/types/view/ActionResult";
import { readJsonObject } from "~~/server/utils/readJsonObject";

/**
 * Follow the cancel link in the notice mailed to the old address of a pending
 * email change (#319): withdraw the change and end every session signed in to
 * the account. No sign-in: the token is the proof. POST, sent only when the
 * person presses the page's button, so a mail scanner that fetches the link
 * cannot sign the owner out.
 */
export default defineEventHandler(async (event) => {
	const { token } = (await readJsonObject(event)) ?? {};

	const limit = await resolve(event, "rateLimitService").consume("completeVerificationIp", getClientIp(event));
	if (!limit.Allowed) {
		return new ActionResult<null>(false, "Rate limit exceeded (completeVerificationIp). Please wait a while and try again.", null);
	}

	const result = await resolve(event, "emailService").cancelEmailChangeByLink(typeof token === "string" ? token.trim() : null);

	// A browser signed in to the account (this one included) finds its
	// session ended on its next request (`assertAccountActive`).
	return new ActionResult<null>(result.Success, result.Message, null);
});
