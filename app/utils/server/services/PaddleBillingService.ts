import { createHmac, timingSafeEqual } from "node:crypto";
import {
    COMPLIMENTARY_REASON_MAX_LENGTH,
    type ComplimentaryGrantOutcome,
    type ComplimentaryRevokeOutcome,
    type IBillingService,
    type WebhookOutcome,
} from "./interfaces/IBillingService";
import type { IUserRepository, SubscriptionEventState } from "../repositories/interfaces/IUserRepository";
import type { SubscriptionView } from "~~/shared/types/view/SubscriptionView";
import type { User } from "~~/shared/types/repository/User";
import { isLiveSubscriptionStatus, isSubscriptionStatus } from "~~/shared/types/SubscriptionStatus";

interface PaddleBillingServiceDependencies {
    userRepository: IUserRepository;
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

/** The subscription fields this service reads out of a `subscription.*` event. */
type PaddleSubscription = {
    id: string;
    status: string;
    customer_id: string;
    created_at: string;
    custom_data: Record<string, unknown> | null;
    current_billing_period: { starts_at: string; ends_at: string } | null;
    scheduled_change: { action: string; effective_at: string; resume_at: string | null } | null;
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

    constructor({ userRepository }: PaddleBillingServiceDependencies) {
        this.userRepository = userRepository;
    }

    private webhookSecret(): string {
        return (process.env.PADDLE_WEBHOOK_SECRET ?? "").trim();
    }

    isConfigured(): boolean {
        return this.webhookSecret().length > 0;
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
        const secret = this.webhookSecret();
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

        const subscription = this.parseSubscription(event.data);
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
            subscription_cancels_at: this.scheduledInstant(subscription, "cancel"),
            subscription_resumes_at: this.scheduledInstant(subscription, "resume"),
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

    private parseSubscription(data: Record<string, unknown>): PaddleSubscription | null {
        if (
            typeof data.id !== "string"
            || typeof data.status !== "string"
            || typeof data.customer_id !== "string"
            || typeof data.created_at !== "string"
        ) return null;

        const period = isRecord(data.current_billing_period)
            && typeof data.current_billing_period.starts_at === "string"
            && typeof data.current_billing_period.ends_at === "string"
            ? { starts_at: data.current_billing_period.starts_at, ends_at: data.current_billing_period.ends_at }
            : null;

        const change = isRecord(data.scheduled_change)
            && typeof data.scheduled_change.action === "string"
            && typeof data.scheduled_change.effective_at === "string"
            ? {
                action: data.scheduled_change.action,
                effective_at: data.scheduled_change.effective_at,
                resume_at: typeof data.scheduled_change.resume_at === "string" ? data.scheduled_change.resume_at : null,
            }
            : null;

        return {
            id: data.id,
            status: data.status,
            customer_id: data.customer_id,
            created_at: data.created_at,
            custom_data: isRecord(data.custom_data) ? data.custom_data : null,
            current_billing_period: period,
            scheduled_change: change,
        };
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

    /**
     * The instant a scheduled change of the given kind takes effect, or null
     * when none is scheduled. A cancellation is the default when a customer
     * cancels (it takes effect at the end of the period). A resume is either
     * scheduled on a paused subscription, or attached to a scheduled pause as
     * the date it lifts again; both mean the provider will charge again.
     */
    private scheduledInstant(subscription: PaddleSubscription, kind: "cancel" | "resume"): number | null {
        const change = subscription.scheduled_change;
        if (change === null) return null;

        let instant: string | null = null;
        if (change.action === kind) instant = change.effective_at;
        else if (kind === "resume" && change.action === "pause") instant = change.resume_at;
        if (instant === null) return null;

        const parsed = Date.parse(instant);
        return Number.isNaN(parsed) ? null : parsed;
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

/** Whether the value is a string `Date.parse` reads as an instant. */
function isInstant(value: unknown): value is string {
    return typeof value === "string" && !Number.isNaN(Date.parse(value));
}

/**
 * Why the subscription's billing period or scheduled change cannot be read,
 * or null when each is either absent (null) or well formed. Paddle sends both
 * as null when there is none, never as a partial object.
 */
function nestedDateProblem(data: Record<string, unknown>): string | null {
    const period = data.current_billing_period;
    if (period != null && (!isRecord(period) || !isInstant(period.starts_at) || !isInstant(period.ends_at))) {
        return "current_billing_period does not hold a start and end date";
    }

    const change = data.scheduled_change;
    if (change != null) {
        if (!isRecord(change) || typeof change.action !== "string" || !isInstant(change.effective_at)) {
            return "scheduled_change.effective_at is not a date";
        }
        if (change.resume_at != null && !isInstant(change.resume_at)) {
            return "scheduled_change.resume_at is not a date";
        }
    }

    return null;
}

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

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
