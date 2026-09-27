/**
 * The hosted plan's subscription state, as `users.subscription_status` stores
 * it. Mirrors the `subscription_status` enum in `shared/db/schema.ts`; keep
 * the two lists in step.
 */
export const SUBSCRIPTION_STATUSES = ["trialing", "active", "past_due", "paused", "canceled"] as const;

export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

export function isSubscriptionStatus(value: unknown): value is SubscriptionStatus {
    return typeof value === "string" && (SUBSCRIPTION_STATUSES as readonly string[]).includes(value);
}

/**
 * A status the provider is still billing (or will bill, for a trial). Only a
 * subscription in one of these may take over from the one an account already
 * tracks; a canceled or paused one never replaces a live one.
 */
export function isLiveSubscriptionStatus(status: SubscriptionStatus): boolean {
    return status === "trialing" || status === "active" || status === "past_due";
}
