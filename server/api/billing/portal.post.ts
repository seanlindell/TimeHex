import type { PortalOutcome } from "~/utils/server/services/interfaces/IBillingService";
import { ActionResult } from "~~/shared/types/view/ActionResult";
import { requireBillingSession } from "~~/server/utils/requireBillingSession";

/** Shown on the settings page as they are. */
const REFUSALS: Record<Extract<PortalOutcome, { Status: "refused" }>["Reason"], string> = {
	not_configured: "Subscriptions can't be managed on this server.",
	no_customer: "This subscription can't be opened from here. Use the link in your receipt from Paddle, or contact support.",
	provider_unavailable: "Paddle, our payment provider, can't be reached right now. Please try again in a few minutes.",
};

// Answers a link to Paddle's customer portal. The link signs its holder in, so
// it is made per visit, never stored, and only for a browser session.
export default defineEventHandler(async (event) => {
	const caller = await requireBillingSession(event);
	if ("refusal" in caller) return new ActionResult<null>(false, caller.refusal, null);

	const outcome = await resolve(event, "billingService").openPortal(caller.userId);
	return outcome.Status === "open"
		? new ActionResult<{ Url: string }>(true, "Portal ready", { Url: outcome.Url })
		: new ActionResult<null>(false, REFUSALS[outcome.Reason], null);
});
