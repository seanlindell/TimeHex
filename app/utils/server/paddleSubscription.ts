/**
 * The fields the app reads out of Paddle's subscription entity, which a
 * `subscription.*` webhook and the API carry in the same shape.
 */
export type PaddleSubscription = {
    id: string;
    status: string;
    customer_id: string;
    created_at: string;
    custom_data: Record<string, unknown> | null;
    current_billing_period: { starts_at: string; ends_at: string } | null;
    scheduled_change: { action: string; effective_at: string; resume_at: string | null } | null;
};

export function parsePaddleSubscription(data: Record<string, unknown>): PaddleSubscription | null {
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
 * The instant a scheduled change of the given kind takes effect, or null
 * when none is scheduled. A cancellation is the default when a customer
 * cancels (it takes effect at the end of the period). A resume is either
 * scheduled on a paused subscription, or attached to a scheduled pause as
 * the date it lifts again; both mean the provider will charge again.
 */
export function scheduledInstant(subscription: PaddleSubscription, kind: "cancel" | "resume"): number | null {
    const change = subscription.scheduled_change;
    if (change === null) return null;

    let instant: string | null = null;
    if (change.action === kind) instant = change.effective_at;
    else if (kind === "resume" && change.action === "pause") instant = change.resume_at;
    if (instant === null) return null;

    const parsed = Date.parse(instant);
    return Number.isNaN(parsed) ? null : parsed;
}

/** Whether the value is a string `Date.parse` reads as an instant. */
function isInstant(value: unknown): value is string {
    return typeof value === "string" && !Number.isNaN(Date.parse(value));
}

/**
 * Why the subscription's billing period or scheduled change cannot be read,
 * or null when each is either absent (null) or well formed. Paddle sends both
 * as null when there is none, never as a partial object.
 */
export function nestedDateProblem(data: Record<string, unknown>): string | null {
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

export function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
