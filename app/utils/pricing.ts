/**
 * What the hosted plan costs (#123). The landing and pricing pages read it from
 * here, so the price is written once. It must match the price in Paddle, and
 * the copy around it must match the payment terms in /terms and /refund.
 */
export const hostedPlan = {
	/** Charged once per period, in US dollars. */
	price: "$25",
	period: "year",
	/** The yearly price over twelve months, rounded to the cent. */
	perMonth: "$2.08",
} as const;
