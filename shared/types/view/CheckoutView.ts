/**
 * Why a checkout was not opened.
 *
 * - `not_configured`: this instance sells nothing.
 * - `complimentary`: a comp that never ends already covers the account.
 * - `email_unverified`: the owner has not proved the address the provider
 *   would file the payment under.
 * - `already_subscribed`: the stored state or the provider has a
 *   subscription that is not canceled, so a second one would overlap it. It
 *   may be one an earlier account with this address bought.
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

/** The answer to `POST /api/billing/checkout`: a transaction to open on /checkout, or why there is none. */
export type CheckoutView =
    | { TransactionId: string; Refusal: null }
    | { TransactionId: null; Refusal: CheckoutRefusal };
