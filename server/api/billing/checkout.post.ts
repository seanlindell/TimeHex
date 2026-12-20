import type { CheckoutRefusal, CheckoutView } from "~~/shared/types/view/CheckoutView";
import { ActionResult } from "~~/shared/types/view/ActionResult";
import { requireBillingSession } from "~~/server/utils/requireBillingSession";

/** Shown on the settings page as they are. */
const REFUSALS: Record<CheckoutRefusal, string> = {
	not_configured: "Subscriptions aren't available on this server.",
	not_found: "Your account could not be found.",
	complimentary: "Your account has a complimentary plan, so there is nothing to pay for.",
	email_unverified: "Please verify your email address first. Your receipts and subscription are tied to it.",
	already_subscribed: "There is already a subscription for this account or its email address. You can manage it in Paddle's customer portal.",
	payment_processing: "Your last payment is still being processed. Please reload the page in a minute.",
	customer_taken: "Your email address is already linked to another account's subscription. Please contact support.",
	provider_unavailable: "Paddle, our payment provider, can't be reached right now. You haven't been charged. Please try again in a few minutes.",
};

// Starts a checkout: answers the Paddle transaction for /checkout to open. The
// transaction is made here rather than in the browser, so that the account it
// names (`custom_data.user_id`) is not the browser's to choose. A refusal
// carries its reason too, so that the page can offer the portal where it helps.
export default defineEventHandler(async (event) => {
	const caller = await requireBillingSession(event);
	if ("refusal" in caller) return new ActionResult<null>(false, caller.refusal, null);

	const outcome = await resolve(event, "billingService").openCheckout(caller.userId);
	return outcome.Status === "open"
		? new ActionResult<CheckoutView>(true, "Checkout ready", { TransactionId: outcome.TransactionId, Refusal: null })
		: new ActionResult<CheckoutView>(false, REFUSALS[outcome.Reason], { TransactionId: null, Refusal: outcome.Reason });
});
