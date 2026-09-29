import { createHmac, timingSafeEqual } from "node:crypto";
import type { IBillingService, WebhookOutcome } from "./interfaces/IBillingService";
import type { IUserRepository, SubscriptionEventState } from "../repositories/interfaces/IUserRepository";
import type { SubscriptionView } from "~~/shared/types/view/SubscriptionView";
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
        if (!this.isConfigured()) {
            return { Status: null, PaidThrough: null, CancelsAt: null, ResumesAt: null };
        }

        const user = await this.userRepository.getUserById(userId);

        return {
            Status: user?.subscription_status ?? null,
            PaidThrough: user?.paid_through ?? null,
            CancelsAt: user?.subscription_cancels_at ?? null,
            ResumesAt: user?.subscription_resumes_at ?? null,
        };
    }

    async isStillBilling(userId: number): Promise<boolean> {
        const subscription = await this.getSubscription(userId);
        if (subscription.Status === null) return false;
        if (subscription.Status === "paused") return subscription.ResumesAt !== null;
        return isLiveSubscriptionStatus(subscription.Status) && subscription.CancelsAt === null;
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
        if (!Number.isInteger(stampedId) || stampedId <= 0) return null;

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
