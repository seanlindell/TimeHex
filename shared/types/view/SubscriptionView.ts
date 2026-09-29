import type { SubscriptionStatus } from "~~/shared/types/SubscriptionStatus";

/**
 * An account's hosted-plan subscription, as the web app and the iOS app read
 * it. The provider's own identifiers stay server-side.
 */
export type SubscriptionView = {
    /** Null when the account has never had a subscription. */
    Status: SubscriptionStatus | null;
    /** Epoch ms the account is paid through, or null when it never was. */
    PaidThrough: number | null;
    /**
     * Epoch ms a cancellation the provider has accepted takes effect, or
     * null when none is scheduled. The status stays live until then.
     */
    CancelsAt: number | null;
    /** Epoch ms a paused subscription is scheduled to resume, or null. */
    ResumesAt: number | null;
};
