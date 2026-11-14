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

/** What granting a complimentary plan came to. */
export type ComplimentaryGrantOutcome =
    | {
        Status: "granted";
        UserId: number;
        Since: number;
        /** Epoch ms the comp ends, or null when it never does. */
        Until: number | null;
        /**
         * Whether the stored provider state says the account will still be
         * charged — a subscription bought before the comp. A comp does not
         * cancel it; that has to be done with the provider. Read from what
         * the webhooks stored whether or not billing is configured here,
         * because the command that grants comps usually runs without the
         * provider's secret.
         */
        ProviderStillBilling: boolean;
    }
    | { Status: "invalid"; Reason: string }
    | { Status: "not_found" };

/** What removing a complimentary plan came to. */
export type ComplimentaryRevokeOutcome = "revoked" | "not_complimentary" | "not_found";

/** The longest reason a comp can carry (`users.complimentary_reason`). */
export const COMPLIMENTARY_REASON_MAX_LENGTH = 255;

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
     * Whether the account may use the hosted plan in full right now — the
     * one answer the lapsed-plan rules (#134) and the clients gate on. True
     * when billing is not configured (nothing can lapse), when a
     * complimentary plan covers the account, or when the provider reports a
     * subscription that is trialing, active or past due, or that is paid up
     * to an instant still to come. False for an account that does not exist.
     *
     * Distinct from `isStillBilling`: a comp makes an account entitled but
     * never makes it billed, so a comped account with no subscription can
     * be deleted.
     */
    isEntitled(userId: number): Promise<boolean>;

    /**
     * Put the account on a complimentary plan, replacing any comp it held.
     * `until` is the epoch ms it ends, which must be in the future, or null
     * for a comp that never ends; `reason` is the operator's note, required.
     * Never touches the subscription state, and no webhook can undo it.
     */
    grantComplimentary(userId: number, until: number | null, reason: string): Promise<ComplimentaryGrantOutcome>;

    /** Take the account off its complimentary plan. */
    revokeComplimentary(userId: number): Promise<ComplimentaryRevokeOutcome>;

    /**
     * Grandfather every account onto an open-ended complimentary plan — the
     * billing-launch step (#135). Accounts that already hold an open-ended
     * comp keep it as it is. Returns how many accounts changed.
     */
    grandfatherAllAccounts(reason: string): Promise<number>;

    /**
     * Verify and apply one webhook delivery. `rawBody` must be the request
     * body exactly as received — the signature covers its bytes, so parsing
     * and re-serializing it first breaks verification.
     */
    handleWebhook(rawBody: string, signatureHeader: string | null | undefined): Promise<WebhookOutcome>;
}
