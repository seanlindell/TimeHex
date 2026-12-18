import { ActionResult } from "~~/shared/types/view/ActionResult";
import { readJsonObject } from "~~/server/utils/readJsonObject";

/**
 * Follow the confirmation link mailed to the new address of a pending email
 * change (#319). No sign-in: the token is the proof, as with a verification
 * link. POST, from the page the link opens, so a mail scanner that fetches
 * the link changes nothing by itself.
 */
export default defineEventHandler(async (event) => {
	const { token } = (await readJsonObject(event)) ?? {};

	// An unauthenticated token lookup; a person follows their link once or
	// twice. The same budget as the verification link (#286, SEC2-4).
	const limit = await resolve(event, "rateLimitService").consume("completeVerificationIp", getClientIp(event));
	if (!limit.Allowed) {
		return new ActionResult<null>(false, "Rate limit exceeded (completeVerificationIp). Please wait a while and try again.", null);
	}

	const result = await resolve(event, "emailService").confirmEmailChange(typeof token === "string" ? token.trim() : null);

	return new ActionResult<null>(result.Success, result.Message, null);
});
