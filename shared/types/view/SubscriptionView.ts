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
    /**
     * Whether a complimentary plan covers the account right now: it is not
     * billed for the hosted plan, whatever `Status` says. Independent of the
     * subscription fields, which describe only what the provider reports.
     */
    Complimentary: boolean;
    /**
     * Epoch ms the complimentary plan ends, or null when it never does (or
     * there is none — see `Complimentary`).
     */
    ComplimentaryUntil: number | null;
    /**
     * Whether the account may use the hosted plan in full right now: billing
     * is off on this instance, a complimentary plan covers it, or the
     * provider reports a subscription that is live or paid up to a later
     * instant. The one answer clients should gate on; the other fields are
     * for explaining it.
     */
    Entitled: boolean;
};
