import { createHmac, timingSafeEqual } from "node:crypto";
import {
    COMPLIMENTARY_REASON_MAX_LENGTH,
    type ComplimentaryGrantOutcome,
    type ComplimentaryRevokeOutcome,
    type BillingSnapshot,
    type CheckoutOutcome,
    type DeletionClearance,
    type PortalOutcome,
    type IBillingService,
    type WebhookOutcome,
} from "./interfaces/IBillingService";
import { PaddleApiError, type IPaddleApiService, type PaddleTransaction } from "./interfaces/IPaddleApiService";
import type { IUserRepository, SubscriptionEventState } from "../repositories/interfaces/IUserRepository";
import type { SubscriptionView } from "~~/shared/types/view/SubscriptionView";
import type { CheckoutRefusal } from "~~/shared/types/view/CheckoutView";
import type { BillingConfigView } from "~~/shared/types/view/BillingConfigView";
import type { User } from "~~/shared/types/repository/User";
import { logServerError } from "~~/shared/server/errorLog";
import { isLiveSubscriptionStatus, isSubscriptionStatus } from "~~/shared/types/SubscriptionStatus";
import { isPaddleApiConfigured, isPaddleCheckoutConfigured, isPaddleConfigured, paddleConfig } from "../paddleConfig";
import { isRecord, nestedDateProblem, parsePaddleSubscription, scheduledInstant, type PaddleSubscription } from "../paddleSubscription";

interface PaddleBillingServiceDependencies {
    userRepository: IUserRepository;
    paddleApiService: IPaddleApiService;
}

/**
 * How far a delivery's `ts` may sit from this server's clock. Paddle's own SDK
 * allows five seconds; this is looser because a replayed event is harmless
 * here — applying it again is a no-op past the `subscription_updated_at`
 * guard — while clock skew between two hosts is real and would otherwise
 * turn every delivery into a retry.
 */
const SIGNATURE_MAX_AGE_SECONDS = 5 * 60;

/** The envelope every Paddle webhook shares. */
type PaddleEvent = {
    event_id: string;
    event_type: string;
    occurred_at: string;
    data: Record<string, unknown>;
};

/**
 * Paddle Billing behind `IBillingService`.
 *
 * Every `subscription.*` webhook carries the whole subscription, so the
 * service treats them all the same way: verify the signature, find the
 * account, store the status and the period end. Paddle delivers at least once
 * and in no guaranteed order, so the repository applies an event only when it
 * is newer than the one already stored, and a duplicate or a late delivery
 * is reported as ignored rather than applied.
 *
 * The account is found through the subscription id when an account already
 * tracks it, and otherwise through `custom_data.user_id`, which the checkout
 * sets on the transaction and Paddle copies to the subscription. An account
 * tracks one subscription — the one Paddle created most recently — and the
 * repository decides, in one statement, whether an event supersedes what is
 * stored.
 *
 * Complimentary plans (#135) live in their own columns, which no webhook
 * writes: a comp makes an account entitled whatever the provider reports, and
 * the provider's events can neither grant one nor take one away.
 *
 * Signature: https://developer.paddle.com/webhooks/about/signature-verification
 */
export class PaddleBillingService implements IBillingService {

    private userRepository: IUserRepository;
    private paddleApiService: IPaddleApiService;

    constructor({ userRepository, paddleApiService }: PaddleBillingServiceDependencies) {
        this.userRepository = userRepository;
        this.paddleApiService = paddleApiService;
    }

    isConfigured(): boolean {
        return isPaddleConfigured();
    }

    getConfig(): BillingConfigView {
        const checkoutOpen = isPaddleCheckoutConfigured();
        const { clientToken, sandbox } = paddleConfig();
        return {
            Enabled: this.isConfigured(),
            CheckoutOpen: checkoutOpen,
            PortalOpen: isPaddleApiConfigured(),
            ClientToken: checkoutOpen ? clientToken : null,
            Sandbox: checkoutOpen && sandbox,
        };
    }

    async openCheckout(userId: number): Promise<CheckoutOutcome> {
        if (!isPaddleCheckoutConfigured()) return refused("not_configured");

        const user = await this.userRepository.getUserById(userId);
        if (user === null) return refused("not_found");
        if (hasActiveComplimentary(user, Date.now()) && user.complimentary_until === null) return refused("complimentary");
        // Wider than `isStillBilling`: a subscription that is set to cancel,
        // or paused, can be taken up again in the portal, and would then
        // charge alongside the new one.
        if (user.subscription_status !== null && user.subscription_status !== "canceled") return refused("already_subscribed");
        if (user.billing_checkout_customer_id === null && !user.email_verified) return refused("email_unverified");

        try {
            return await this.openCheckoutWithProvider(user);
        } catch (error) {
            return refused(this.providerFailure(error));
        }
    }

    private async openCheckoutWithProvider(user: User): Promise<CheckoutOutcome> {
        // The customer first: it may have existed before this account, with a
        // subscription of its own for the next question to find.
        const customerId = user.billing_checkout_customer_id ?? await this.claimCustomer(user);
        if (customerId === null) return refused("customer_taken");

        const { transaction, subscriptions } = await this.askProvider({ ...user, billing_checkout_customer_id: customerId });
        if (subscriptions.length > 0) return refused("already_subscribed");
        if (transaction !== null && isSettling(transaction)) return refused("payment_processing");

        const { priceId } = paddleConfig();
        if (transaction !== null && isPayable(transaction)) {
            if (transaction.CustomerId === customerId && transaction.PriceIds.length === 1 && transaction.PriceIds[0] === priceId) {
                return { Status: "open", TransactionId: transaction.Id };
            }
            // Made for a price this instance no longer sells. Two payable
            // transactions would be two chances to subscribe.
            await this.paddleApiService.cancelTransaction(transaction.Id);
        }

        const created = await this.paddleApiService.createTransaction({ CustomerId: customerId, PriceId: priceId, UserId: user.id });
        if (await this.userRepository.replaceCheckoutTransaction(user.id, user.billing_checkout_transaction_id, created.Id)) {
            return { Status: "open", TransactionId: created.Id };
        }

        // Another checkout was opened at the same moment, or the account was
        // deleted. Nobody has seen this transaction, so it goes.
        await this.paddleApiService.cancelTransaction(created.Id);
        const current = await this.userRepository.getUserById(user.id);
        if (current === null) return refused("not_found");
        return current.billing_checkout_transaction_id === null
            ? refused("provider_unavailable")
            : { Status: "open", TransactionId: current.billing_checkout_transaction_id };
    }

    /**
     * The provider's customer for the account's address, stored as the
     * account's own, or null when it cannot be. Paddle keeps one customer per
     * address, so this may find one with a history, which the portal shows.
     * That is why it takes a verified address, and why one that another
     * account has claimed is refused.
     */
    private async claimCustomer(user: User): Promise<string | null> {
        const customerId = await this.paddleApiService.findOrCreateCustomer(user.email);
        return await this.userRepository.claimCheckoutCustomer(user.id, customerId, user.email) ? customerId : null;
    }

    async openPortal(userId: number): Promise<PortalOutcome> {
        if (!isPaddleApiConfigured()) return { Status: "refused", Reason: "not_configured" };

        // Only the customer the owner claimed with a verified address. The
        // one the webhook stored is whoever the payment was made as, and a
        // portal shows that customer's invoices and payment methods.
        const user = await this.userRepository.getUserById(userId);
        const customerId = user?.billing_checkout_customer_id ?? null;
        if (customerId === null) return { Status: "refused", Reason: "no_customer" };

        try {
            return { Status: "open", Url: await this.paddleApiService.createPortalSession(customerId) };
        } catch (error) {
            return { Status: "refused", Reason: this.providerFailure(error) };
        }
    }

    async clearForDeletion(userId: number): Promise<DeletionClearance> {
        if (!this.isConfigured()) return { Status: "clear", Snapshot: null };

        const user = await this.userRepository.getUserById(userId);
        if (user === null) return { Status: "clear", Snapshot: null };
        const clear: DeletionClearance = { Status: "clear", Snapshot: billingSnapshot(user) };

        if (!isPaddleApiConfigured()) {
            if (providerWillCharge(user)) return { Status: "still_billing" };
            // A checkout this account opened may still be payable, and only
            // the API can cancel it, so this waits until the key is back.
            if (user.billing_checkout_transaction_id !== null) return { Status: "unconfirmed" };
            return clear;
        }

        try {
            const { transaction, subscriptions, trackedIsKnown } = await this.askProvider(user);
            if (subscriptions.some(subscriptionWillCharge)) return { Status: "still_billing" };
            // The provider does not know the subscription the webhooks
            // reported (the key may be for another account): believe them.
            if (!trackedIsKnown && providerWillCharge(user)) return { Status: "still_billing" };
            if (transaction !== null && isSettling(transaction)) return { Status: "unconfirmed" };
            // A checkout left open in a tab could otherwise be paid after the
            // account is gone. If it is paid first, this fails.
            if (transaction !== null && isPayable(transaction)) {
                await this.paddleApiService.cancelTransaction(transaction.Id);
            }
            return clear;
        } catch (error) {
            this.providerFailure(error);
            return { Status: "unconfirmed" };
        }
    }

    async isClearanceCurrent(userId: number, snapshot: BillingSnapshot | null): Promise<boolean> {
        if (snapshot === null) return true;
        const user = await this.userRepository.getUserByIdForUpdate(userId);
        if (user === null) return true;
        const current = billingSnapshot(user);
        return (Object.keys(current) as (keyof BillingSnapshot)[]).every((key) => current[key] === snapshot[key]);
    }

    /**
     * What the provider knows about the account right now: the last checkout
     * transaction, and every subscription that is not canceled. Looks under
     * each customer the account has been linked to, and up by id the ones the
     * account is known to have, in case a payment was made as someone else.
     *
     * The transaction is read first: one that is paid in between still shows
     * as payable here, and then cannot be canceled.
     */
    private async askProvider(user: User): Promise<{
        transaction: PaddleTransaction | null;
        subscriptions: PaddleSubscription[];
        trackedIsKnown: boolean;
    }> {
        const transaction = user.billing_checkout_transaction_id === null
            ? null
            : await this.paddleApiService.getTransaction(user.billing_checkout_transaction_id);

        const customerIds = distinct([user.billing_checkout_customer_id, user.billing_customer_id, transaction?.CustomerId]);
        const subscriptions = customerIds.length === 0 ? [] : await this.paddleApiService.listOpenSubscriptions(customerIds);

        let trackedIsKnown = subscriptions.some((subscription) => subscription.id === user.billing_subscription_id);
        for (const id of distinct([user.billing_subscription_id, transaction?.SubscriptionId])) {
            if (subscriptions.some((subscription) => subscription.id === id)) continue;
            const subscription = await this.paddleApiService.getSubscription(id);
            if (subscription === null) continue;
            if (id === user.billing_subscription_id) trackedIsKnown = true;
            if (subscription.status !== "canceled") subscriptions.push(subscription);
        }

        return { transaction, subscriptions, trackedIsKnown };
    }

    /** Logs a failed provider call; anything else is a bug and goes on up. */
    private providerFailure(error: unknown): "provider_unavailable" {
        if (!(error instanceof PaddleApiError)) throw error;
        logServerError(error.message, error);
        return "provider_unavailable";
    }

    async getSubscription(userId: number): Promise<SubscriptionView> {
        // Billing off means nobody is subscribed, whatever a webhook stored
        // while it was on; the lapsed-plan rules must not fire on an instance
        // that has switched billing off.
        // Entitled, because there is nothing to pay for.
        if (!this.isConfigured()) {
            return {
                Status: null,
                PaidThrough: null,
                CancelsAt: null,
                ResumesAt: null,
                Complimentary: false,
                ComplimentaryUntil: null,
                Entitled: true,
            };
        }

        const user = await this.userRepository.getUserById(userId);
        const now = Date.now();
        const complimentary = user !== null && hasActiveComplimentary(user, now);

        return {
            Status: user?.subscription_status ?? null,
            PaidThrough: user?.paid_through ?? null,
            CancelsAt: user?.subscription_cancels_at ?? null,
            ResumesAt: user?.subscription_resumes_at ?? null,
            Complimentary: complimentary,
            ComplimentaryUntil: complimentary ? (user?.complimentary_until ?? null) : null,
            Entitled: user !== null && (complimentary || hasPaidAccess(user, now)),
        };
    }

    async isStillBilling(userId: number): Promise<boolean> {
        if (!this.isConfigured()) return false;
        const user = await this.userRepository.getUserById(userId);
        return user !== null && providerWillCharge(user);
    }

    async isEntitled(userId: number): Promise<boolean> {
        return (await this.getSubscription(userId)).Entitled;
    }

    async grantComplimentary(userId: number, until: number | null, reason: string): Promise<ComplimentaryGrantOutcome> {
        const note = reason.trim();
        if (note.length === 0) {
            return { Status: "invalid", Reason: "A complimentary plan needs a reason" };
        }
        if (note.length > COMPLIMENTARY_REASON_MAX_LENGTH) {
            return { Status: "invalid", Reason: `The reason is longer than ${COMPLIMENTARY_REASON_MAX_LENGTH} characters` };
        }

        const since = Date.now();
        if (until !== null && (!Number.isSafeInteger(until) || until <= since)) {
            return { Status: "invalid", Reason: "A complimentary plan's end must be a time in the future" };
        }

        const user = await this.userRepository.getUserById(userId);
        if (user === null) return { Status: "not_found" };

        const stored = await this.userRepository.setComplimentary(userId, {
            complimentary_since: since,
            complimentary_until: until,
            complimentary_reason: note,
        });
        if (!stored) return { Status: "not_found" };

        return { Status: "granted", UserId: userId, Since: since, Until: until, ProviderStillBilling: providerWillCharge(user) };
    }

    async revokeComplimentary(userId: number): Promise<ComplimentaryRevokeOutcome> {
        if (await this.userRepository.clearComplimentary(userId)) return "revoked";
        const user = await this.userRepository.getUserById(userId);
        return user === null ? "not_found" : "not_complimentary";
    }

    async grandfatherAllAccounts(reason: string): Promise<number> {
        const note = reason.trim();
        if (note.length === 0 || note.length > COMPLIMENTARY_REASON_MAX_LENGTH) {
            throw new Error(`A grandfathering reason must be 1–${COMPLIMENTARY_REASON_MAX_LENGTH} characters`);
        }

        return await this.userRepository.grantOpenEndedComplimentaryToAll(Date.now(), note);
    }

    async handleWebhook(rawBody: string, signatureHeader: string | null | undefined): Promise<WebhookOutcome> {
        const secret = paddleConfig().webhookSecret;
        if (secret.length === 0) {
            return { Status: "rejected", Code: "not_configured", Reason: "PADDLE_WEBHOOK_SECRET is not set" };
        }

        const signatureProblem = this.verifySignature(rawBody, signatureHeader, secret);
        if (signatureProblem !== null) {
            return { Status: "rejected", Code: "signature", Reason: signatureProblem };
        }

        const event = this.parseEvent(rawBody);
        if (event === null) {
            return { Status: "rejected", Code: "malformed", Reason: "The body is not a Paddle event" };
        }

        if (!event.event_type.startsWith("subscription.")) {
            return { Status: "ignored", Reason: `Event type ${event.event_type} is not tracked` };
        }

        const subscription = parsePaddleSubscription(event.data);
        if (subscription === null) {
            return { Status: "rejected", Code: "malformed", Reason: "The event carries no subscription" };
        }

        if (!isSubscriptionStatus(subscription.status)) {
            return { Status: "ignored", Reason: `Unknown subscription status ${subscription.status}` };
        }

        const occurredAt = parseMicroseconds(event.occurred_at);
        if (occurredAt === null) {
            return { Status: "rejected", Code: "malformed", Reason: "occurred_at is not a date" };
        }

        const createdAt = Date.parse(subscription.created_at);
        if (Number.isNaN(createdAt)) {
            return { Status: "rejected", Code: "malformed", Reason: "The subscription's created_at is not a date" };
        }

        // A billing period or scheduled change that is there but unreadable
        // would otherwise be stored as none at all, clearing paid_through or
        // a scheduled cancellation on a guess (#289).
        const nestedProblem = nestedDateProblem(event.data);
        if (nestedProblem !== null) {
            return { Status: "rejected", Code: "malformed", Reason: nestedProblem };
        }

        const userId = await this.resolveUserId(subscription);
        if (userId === null) {
            return { Status: "ignored", Reason: `No account claims subscription ${subscription.id}` };
        }

        const state: SubscriptionEventState = {
            subscription_status: subscription.status,
            paid_through: this.periodEnd(subscription),
            billing_customer_id: subscription.customer_id,
            billing_subscription_id: subscription.id,
            billing_subscription_created_at: createdAt,
            subscription_cancels_at: scheduledInstant(subscription, "cancel"),
            subscription_resumes_at: scheduledInstant(subscription, "resume"),
            subscription_updated_at: occurredAt,
        };

        const applied = await this.userRepository.applySubscriptionEvent(userId, state);
        if (!applied) {
            return { Status: "ignored", Reason: `Event ${event.event_id} does not supersede the stored state` };
        }

        return { Status: "applied", UserId: userId, EventType: event.event_type };
    }

    /**
     * Null when the header proves the body came from Paddle recently; the
     * reason otherwise. `Paddle-Signature` is `ts=<unix seconds>;h1=<hex>`,
     * possibly with more than one `h1` while a secret is being rotated, and
     * each `h1` is HMAC-SHA256 over `<ts>:<raw body>`.
     */
    private verifySignature(rawBody: string, header: string | null | undefined, secret: string): string | null {
        if (typeof header !== "string" || header.length === 0) {
            return "Missing Paddle-Signature header";
        }

        let timestamp: string | null = null;
        const hashes: string[] = [];
        for (const part of header.split(";")) {
            const separator = part.indexOf("=");
            if (separator === -1) continue;
            const key = part.slice(0, separator).trim();
            const value = part.slice(separator + 1).trim();
            if (key === "ts") timestamp = value;
            if (key === "h1") hashes.push(value);
        }

        if (timestamp === null || !/^\d+$/.test(timestamp) || hashes.length === 0) {
            return "Malformed Paddle-Signature header";
        }

        const age = Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp));
        if (age > SIGNATURE_MAX_AGE_SECONDS) {
            return "Signature timestamp is too far from the server clock";
        }

        const expected = createHmac("sha256", secret).update(`${timestamp}:${rawBody}`).digest();
        const matches = hashes.some((hash) => {
            if (!/^[0-9a-f]+$/i.test(hash)) return false;
            const given = Buffer.from(hash, "hex");
            return given.length === expected.length && timingSafeEqual(given, expected);
        });

        return matches ? null : "Signature does not match";
    }

    private parseEvent(rawBody: string): PaddleEvent | null {
        let parsed: unknown;
        try {
            parsed = JSON.parse(rawBody);
        } catch {
            return null;
        }

        if (!isRecord(parsed) || !isRecord(parsed.data)) return null;
        const { event_id, event_type, occurred_at, data } = parsed;
        if (typeof event_id !== "string" || typeof event_type !== "string" || typeof occurred_at !== "string") return null;

        return { event_id, event_type, occurred_at, data };
    }

    /**
     * A subscription an account already tracks stays with that account,
     * whatever a later event's `custom_data` says. Otherwise the
     * `custom_data.user_id` the checkout stamped decides. Neither means the
     * subscription belongs to nobody here — a test event from the dashboard,
     * say — and it is ignored rather than guessed at.
     */
    private async resolveUserId(subscription: PaddleSubscription): Promise<number | null> {
        const owner = await this.userRepository.getUserByBillingSubscriptionId(subscription.id);
        if (owner !== null) return owner.id;

        const stamped = subscription.custom_data?.user_id;
        const stampedId = typeof stamped === "number" ? stamped : typeof stamped === "string" ? Number(stamped) : NaN;
        // Past PostgreSQL's integer range no account can have the id, and the
        // lookup would fail with an error rather than find nobody (#289).
        if (!Number.isInteger(stampedId) || stampedId <= 0 || stampedId > MAX_USER_ID) return null;

        const user = await this.userRepository.getUserById(stampedId);
        return user?.id ?? null;
    }

    private periodEnd(subscription: PaddleSubscription): number | null {
        const endsAt = subscription.current_billing_period?.ends_at;
        if (endsAt === undefined) return null;
        const parsed = Date.parse(endsAt);
        return Number.isNaN(parsed) ? null : parsed;
    }
}

/** The largest id `users.id`, a PostgreSQL `integer`, can hold. */
const MAX_USER_ID = 2_147_483_647;

/** Whether a complimentary plan covers the account at `now`. */
function hasActiveComplimentary(user: User, now: number): boolean {
    if (user.complimentary_since === null) return false;
    return user.complimentary_until === null || user.complimentary_until > now;
}

/**
 * Whether the provider's stored state gives the account the hosted plan at
 * `now`: a subscription the provider still bills (a past-due one is in
 * dunning, and keeps access while the provider retries), or one paid up to a
 * later instant — a canceled or paused subscription keeps what was paid for.
 */
function hasPaidAccess(user: User, now: number): boolean {
    if (user.subscription_status !== null && isLiveSubscriptionStatus(user.subscription_status)) return true;
    return user.paid_through !== null && user.paid_through > now;
}

function refused(reason: CheckoutRefusal): CheckoutOutcome {
    return { Status: "refused", Reason: reason };
}

function distinct(ids: (string | null | undefined)[]): string[] {
    return [...new Set(ids.filter((id) => id != null))];
}

/** A transaction whose checkout can still take a payment. */
function isPayable(transaction: PaddleTransaction): boolean {
    return transaction.Status === "draft" || transaction.Status === "ready";
}

/**
 * A transaction that was paid, or billed, and has no subscription yet. Paddle
 * passes through this in about a second on the way to `completed`.
 */
function isSettling(transaction: PaddleTransaction): boolean {
    return transaction.SubscriptionId === null && ["billed", "paid", "past_due"].includes(transaction.Status);
}

/** `providerWillCharge`, for a subscription as the API describes it. A status the app does not know counts as charging. */
function subscriptionWillCharge(subscription: PaddleSubscription): boolean {
    if (subscription.status === "canceled") return false;
    if (subscription.status === "paused") return scheduledInstant(subscription, "resume") !== null;
    return scheduledInstant(subscription, "cancel") === null;
}

function billingSnapshot(user: User): BillingSnapshot {
    return {
        CustomerId: user.billing_customer_id,
        SubscriptionId: user.billing_subscription_id,
        CheckoutCustomerId: user.billing_checkout_customer_id,
        CheckoutTransactionId: user.billing_checkout_transaction_id,
        UpdatedAt: user.subscription_updated_at,
    };
}

/**
 * Whether the stored provider state says the account will be charged again:
 * a subscription the provider still bills with no cancellation scheduled, or
 * a paused one with a resume scheduled. A complimentary plan plays no part —
 * it never makes an account billed, and never stops a subscription's charges.
 */
function providerWillCharge(user: User): boolean {
    const status = user.subscription_status;
    if (status === null) return false;
    if (status === "paused") return user.subscription_resumes_at !== null;
    return isLiveSubscriptionStatus(status) && user.subscription_cancels_at === null;
}

/**
 * An RFC 3339 instant as epoch microseconds, or null when it is not one.
 * `Date.parse` keeps three fractional digits; Paddle writes six, and two
 * events inside one millisecond must still order.
 */
function parseMicroseconds(instant: string): number | null {
    const milliseconds = Date.parse(instant);
    if (Number.isNaN(milliseconds)) return null;

    const fraction = /\.(\d+)(?:Z|[+-]\d{2}:\d{2})$/.exec(instant)?.[1] ?? "";
    const beyondMilliseconds = Number(fraction.slice(3, 6).padEnd(3, "0"));

    return milliseconds * 1000 + beyondMilliseconds;
}
