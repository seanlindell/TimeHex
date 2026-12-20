import type { SubscriptionView } from "~~/shared/types/view/SubscriptionView";
import type { BillingConfigView } from "~~/shared/types/view/BillingConfigView";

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

/**
 * Why a checkout was not opened.
 *
 * - `not_configured`: this instance sells nothing.
 * - `complimentary`: a comp that never ends already covers the account.
 * - `email_unverified`: the owner has not proved the address the provider
 *   would file the payment under.
 * - `already_subscribed`: the stored state or the provider has a
 *   subscription that is not canceled, so a second one would overlap it.
 * - `payment_processing`: a checkout was just paid and the provider has not
 *   finished with it.
 * - `customer_taken`: another account claimed the provider's customer for
 *   this address, before changing its own.
 * - `provider_unavailable`: the provider did not give a usable answer.
 */
export type CheckoutRefusal =
    | "not_configured"
    | "not_found"
    | "complimentary"
    | "email_unverified"
    | "already_subscribed"
    | "payment_processing"
    | "customer_taken"
    | "provider_unavailable";

/** What asking for a checkout came to. */
export type CheckoutOutcome =
    | { Status: "open"; TransactionId: string }
    | { Status: "refused"; Reason: CheckoutRefusal };

/** What asking for the customer portal came to. */
export type PortalOutcome =
    | { Status: "open"; Url: string }
    | { Status: "refused"; Reason: "not_configured" | "no_customer" | "provider_unavailable" };

/**
 * The stored billing state a deletion was cleared against. Opaque to
 * callers: hand it back to `isClearanceCurrent`.
 */
export type BillingSnapshot = {
    CustomerId: string | null;
    SubscriptionId: string | null;
    CheckoutCustomerId: string | null;
    CheckoutTransactionId: string | null;
    UpdatedAt: number | null;
};

/**
 * Whether an account can be deleted without leaving anybody charged.
 * `unconfirmed` means the provider may still charge and could not be asked,
 * or has a payment in progress.
 */
export type DeletionClearance =
    | { Status: "clear"; Snapshot: BillingSnapshot | null }
    | { Status: "still_billing" }
    | { Status: "unconfirmed" };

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

    /** What billing offers here, for the pages to show. */
    getConfig(): BillingConfigView;

    /**
     * The transaction to open a checkout for, creating the provider's
     * customer and the transaction as needed. Asks the provider first, so
     * neither a subscription no webhook has reported yet nor a second browser
     * tab leads to a second subscription: an account has one payable
     * transaction at a time, and asking again returns the same one.
     */
    openCheckout(userId: number): Promise<CheckoutOutcome>;

    /** A fresh link to the provider's portal for the account's customer. */
    openPortal(userId: number): Promise<PortalOutcome>;

    /**
     * Ask the provider whether deleting the account would leave a
     * subscription charging, and cancel a checkout that could still be paid.
     * An account that never opened a checkout and has no subscription is
     * cleared without asking. Without the provider's API credentials the
     * stored state decides, as `isStillBilling` does.
     */
    clearForDeletion(userId: number): Promise<DeletionClearance>;

    /**
     * Whether nothing about the account's billing changed since the
     * clearance. Locks the account's row, so call it inside the deleting
     * transaction, right before the row goes.
     */
    isClearanceCurrent(userId: number, snapshot: BillingSnapshot | null): Promise<boolean>;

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
