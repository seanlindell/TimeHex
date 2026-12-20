import type { H3Event } from "h3";
import { authorizeRequestDetailed } from "~/utils/authorizeRequest";

/**
 * What the checkout and portal endpoints ask of a caller: a signed-in browser
 * session, since an API key has no business buying a plan or reaching the
 * invoices and payment methods in the portal, and some of the account's
 * budget for calls to the payment provider. Answers the account's id, or the
 * message to refuse with.
 */
export async function requireBillingSession(event: H3Event): Promise<{ userId: number } | { refusal: string }> {
	const { user, via } = await authorizeRequestDetailed(event);
	if (via !== "session") {
		return { refusal: "Managing a subscription needs a signed-in browser session, not an API key" };
	}

	const limit = await resolve(event, "rateLimitService").consume("billingSession", String(user.id), getClientIp(event));
	if (!limit.Allowed) {
		return { refusal: "Too many attempts. Please wait a while before trying again." };
	}

	return { userId: user.id };
}
