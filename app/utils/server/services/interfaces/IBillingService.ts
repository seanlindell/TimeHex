import type { SubscriptionView } from "~~/shared/types/view/SubscriptionView";

/**
 * What handling one webhook delivery came to.
 *
 * - `applied`: the account's subscription state now reflects the event.
 * - `ignored`: a genuine delivery that changes nothing — an event type the
 *   service does not track, a subscription no account claims, or an event
 *   older than the state already stored. The endpoint answers 200 so the
 *   provider stops redelivering it.
 * - `rejected`: the delivery could not be trusted or read. The endpoint
 *   answers 4xx, and the provider retries — which is what should happen while
 *   a secret is misconfigured.
 */
export type WebhookOutcome =
    | { Status: "applied"; UserId: number; EventType: string }
    | { Status: "ignored"; Reason: string }
    | { Status: "rejected"; Code: "not_configured" | "signature" | "malformed"; Reason: string };

/**
 * The hosted plan's billing provider, behind an interface so the provider can
 * change without touching the endpoints or the schema: the container binds
 * `billingService` to one implementation, and everything else talks to this.
 */
export interface IBillingService {
    /** Whether this instance has the provider's credentials. */
    isConfigured(): boolean;

    /** The account's subscription, as the clients read it. */
    getSubscription(userId: number): Promise<SubscriptionView>;

    /**
     * Whether the provider will charge this account again: the subscription
     * is one it still bills (trialing, active or past due) with no
     * cancellation scheduled, or a paused one with a resume scheduled. False
     * whenever billing is not configured.
     */
    isStillBilling(userId: number): Promise<boolean>;

    /**
     * Verify and apply one webhook delivery. `rawBody` must be the request
     * body exactly as received — the signature covers its bytes, so parsing
     * and re-serializing it first breaks verification.
     */
    handleWebhook(rawBody: string, signatureHeader: string | null | undefined): Promise<WebhookOutcome>;
}
