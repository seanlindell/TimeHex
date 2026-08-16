import { RateLimiterPostgres } from "rate-limiter-flexible";
import { db } from "~~/shared/db";
import type {
    IRateLimitService,
    RateLimitAction,
    RateLimitOutcome,
} from "./interfaces/IRateLimitService";

/**
 * Per-action limits: at most `points` requests per `duration` seconds, keyed by
 * IP / email / user id. Tune the numbers here. Every limiter shares one
 * Postgres table; `keyPrefix` namespaces each limiter's keys within it so they
 * never collide.
 */
const LIMITS: Record<RateLimitAction, { keyPrefix: string; points: number; duration: number }> = {
    forgotPasswordIp: { keyPrefix: "fp_ip", points: 10, duration: 60 * 60 },
    forgotPasswordEmail: { keyPrefix: "fp_email", points: 3, duration: 60 * 60 },
    verificationEmail: { keyPrefix: "verify", points: 5, duration: 60 * 60 },
    passwordResetEmail: { keyPrefix: "reset", points: 5, duration: 60 * 60 },
    accountDeletionEmail: { keyPrefix: "delete", points: 5, duration: 60 * 60 },
    deviceTokenIp: { keyPrefix: "dt_ip", points: 10, duration: 60 * 60 },
    deviceTokenEmail: { keyPrefix: "dt_email", points: 5, duration: 60 * 60 },
    appleAuthIp: { keyPrefix: "ap_ip", points: 20, duration: 60 * 60 },
    // Signup is the only unauthenticated account-creating endpoint, and the
    // native path deliberately carries no CAPTCHA, so this limit — not
    // Turnstile — is the actual ceiling on bulk account creation. Deliberately
    // low: a household behind one NAT will never make five accounts an hour.
    signupIp: { keyPrefix: "su_ip", points: 5, duration: 60 * 60 },
    // Web session login, mirroring the device-token limits: per IP for
    // credential stuffing, per email for targeted guessing.
    loginIp: { keyPrefix: "li_ip", points: 20, duration: 60 * 60 },
    loginEmail: { keyPrefix: "li_email", points: 10, duration: 60 * 60 },
    completeResetPasswordIp: { keyPrefix: "crp_ip", points: 10, duration: 60 * 60 },
    // Exports read the user's full history and compress it, so keep a leaked
    // read-only API key from repeatedly consuming database and CPU capacity.
    dataExport: { keyPrefix: "export", points: 10, duration: 60 * 60 },
};

const TABLE_NAME = "rate_limits";

export class RateLimitService implements IRateLimitService {

    private readonly limiters: Record<RateLimitAction, RateLimiterPostgres>;

    constructor() {
        // Reuse the pg Pool that Drizzle already manages rather than opening a
        // second one. `tableCreated: true` because the `rate_limits` table is
        // created by a Drizzle migration (see shared/db/schema.ts), so the
        // limiter must not try to create it itself at runtime.
        const storeClient = db.$client;

        this.limiters = Object.fromEntries(
            (Object.keys(LIMITS) as RateLimitAction[]).map((action) => [
                action,
                new RateLimiterPostgres({
                    storeClient,
                    storeType: "pool",
                    tableName: TABLE_NAME,
                    tableCreated: true,
                    keyPrefix: LIMITS[action].keyPrefix,
                    points: LIMITS[action].points,
                    duration: LIMITS[action].duration,
                }),
            ]),
        ) as Record<RateLimitAction, RateLimiterPostgres>;
    }

    async consume(action: RateLimitAction, key: string): Promise<RateLimitOutcome> {
        try {
            await this.limiters[action].consume(key, 1);
            return { Allowed: true, RetryAfterSeconds: 0 };
        } catch (rejected) {
            // rate-limiter-flexible rejects with a RateLimiterRes when the limit
            // is hit, but with an Error when the store itself fails.
            if (rejected instanceof Error) {
                // Fail open: a limiter/storage outage must never block a
                // legitimate password-reset or verification email.
                console.error(`RateLimitService: '${action}' limiter error, allowing request`, rejected);
                return { Allowed: true, RetryAfterSeconds: 0 };
            }

            const msBeforeNext = (rejected as { msBeforeNext?: number }).msBeforeNext ?? 0;
            return { Allowed: false, RetryAfterSeconds: Math.max(1, Math.ceil(msBeforeNext / 1000)) };
        }
    }
}
