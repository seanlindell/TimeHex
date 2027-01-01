import type { SubscriptionView } from "~~/shared/types/view/SubscriptionView";

export type SubscriptionSummary = {
	/** The state in a word or two. */
	Label: string;
	/** What it means for the account, with its dates. */
	Detail: string;
	/** Whether the customer has something to fix. */
	Warning: boolean;
};

/** An account's subscription in words, for the settings page. `formatDate` gets epoch ms. */
export function subscriptionSummary(
	subscription: SubscriptionView,
	now: number,
	formatDate: (instant: number) => string,
): SubscriptionSummary {
	const { Status, PaidThrough, CancelsAt, ResumesAt } = subscription;
	const paidThrough = PaidThrough === null ? null : formatDate(PaidThrough);

	if (Status === "past_due") {
		return {
			Label: "Payment overdue",
			Detail: `The last payment didn't go through${paidThrough ? `. Paid through ${paidThrough}` : ""}. Update your payment method to keep the plan.`,
			Warning: true,
		};
	}
	if (Status === "active" || Status === "trialing") {
		const label = Status === "trialing" ? "Trial" : "Active";
		if (CancelsAt !== null) {
			return { Label: `${label}, cancelled`, Detail: `Ends on ${formatDate(CancelsAt)}. You won't be charged again.`, Warning: false };
		}
		return {
			Label: label,
			Detail: paidThrough === null ? "Renews automatically until you cancel." : `Paid through ${paidThrough}, then renews automatically until you cancel.`,
			Warning: false,
		};
	}
	if (Status === "paused") {
		return {
			Label: "Paused",
			Detail: ResumesAt === null ? "You won't be charged while it is paused." : `Resumes, and charges again, on ${formatDate(ResumesAt)}.`,
			Warning: false,
		};
	}
	if (Status === "canceled") {
		return PaidThrough !== null && PaidThrough > now
			? { Label: "Cancelled", Detail: `Paid through ${paidThrough}. You won't be charged again.`, Warning: false }
			: { Label: "Lapsed", Detail: paidThrough === null ? "Your subscription has ended." : `Your subscription was paid through ${paidThrough}.`, Warning: false };
	}
	return { Label: "Not subscribed", Detail: "This account has no subscription.", Warning: false };
}
