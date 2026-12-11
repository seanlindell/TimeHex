import { logServerError } from "~~/shared/server/errorLog";
import { RateLimiterPostgres } from "rate-limiter-flexible";
import { db } from "~~/shared/db";
import type {
    IRateLimitService,
    RateLimitAction,
    RateLimitOutcome,
} from "./interfaces/IRateLimitService";
import type { IRateLimitViolationRepository } from "../repositories/interfaces/IRateLimitViolationRepository";
import type { RateLimitKeyType } from "~~/shared/types/repository/RateLimitViolation";

interface RateLimitServiceDependencies {
    rateLimitViolationRepository: IRateLimitViolationRepository;
}

/**
 * Per-action limits: at most `points` requests per `duration` seconds, keyed by
 * IP / email / user id. Tune the numbers here. Every limiter shares one
 * Postgres table; `keyPrefix` namespaces each limiter's keys within it so they
 * never collide. `keyType` is what the key *is*, recorded on every violation so
 * the log can be grouped without parsing action names.
 */
const LIMITS: Record<
    RateLimitAction,
    {
        keyPrefix: string;
        keyType: RateLimitKeyType;
        points: number;
        duration: number;
        /** Refuse, rather than allow, while the limiter's store is failing. */
        failClosed?: true;
    }
> = {
    forgotPasswordIp: { keyPrefix: "fp_ip", keyType: "ip", points: 10, duration: 60 * 60 },
    forgotPasswordEmail: { keyPrefix: "fp_email", keyType: "email", points: 3, duration: 60 * 60 },
    verificationEmail: { keyPrefix: "verify", keyType: "user", points: 5, duration: 60 * 60 },
    passwordResetEmail: { keyPrefix: "reset", keyType: "user", points: 5, duration: 60 * 60 },
    accountDeletionEmail: { keyPrefix: "delete", keyType: "user", points: 5, duration: 60 * 60 },
    deviceTokenIp: { keyPrefix: "dt_ip", keyType: "ip", points: 10, duration: 60 * 60 },
    deviceTokenEmail: { keyPrefix: "dt_email", keyType: "email", points: 5, duration: 60 * 60 },
    appleAuthIp: { keyPrefix: "ap_ip", keyType: "ip", points: 20, duration: 60 * 60 },
    // Signup is the only unauthenticated account-creating endpoint, and the
    // native path deliberately carries no CAPTCHA, so this limit — not
    // Turnstile — is the actual ceiling on bulk account creation. Deliberately
    // low: a household behind one NAT will never make five accounts an hour.
    signupIp: { keyPrefix: "su_ip", keyType: "ip", points: 5, duration: 60 * 60 },
    // Web session login, mirroring the device-token limits: per IP for
    // credential stuffing, per email for targeted guessing.
    loginIp: { keyPrefix: "li_ip", keyType: "ip", points: 20, duration: 60 * 60 },
    loginEmail: { keyPrefix: "li_email", keyType: "email", points: 10, duration: 60 * 60 },
    completeResetPasswordIp: { keyPrefix: "crp_ip", keyType: "ip", points: 10, duration: 60 * 60 },
    // A full-history export reads every row the account owns and, for CSV,
    // compresses it, so it is the most expensive read there is. Generous for
    // a person or a nightly backup job, both formats counted together; a
    // loop requesting it back to back is what this stops.
    dataExport: { keyPrefix: "export", keyType: "user", points: 20, duration: 60 * 60 },
    // A Toggl import preview or commit parses up to 16 MiB of CSV; a commit
    // writes up to 100,000 entries in one transaction.
    dataImport: { keyPrefix: "import", keyType: "user", points: 60, duration: 60 * 60 },
    // The current password an email change re-enters. Per account, because
    // the caller is already authorized (possibly by a leaked API key) and
    // this is the one place it could guess the password.
    // Fail closed: unlike an email that must still go out, an unlimited
    // password guess is the thing to prevent, and the email can wait.
    emailChangePassword: { keyPrefix: "ecp", keyType: "user", points: 10, duration: 60 * 60, failClosed: true },
    // The password or emailed code an account deletion re-enters, for the
    // same reason and with the same limit as the email change above. Its own
    // budget rather than that one's, so a run of mistyped deletions does not
    // also lock the owner out of changing their email.
    accountDeletionProof: { keyPrefix: "dap", keyType: "user", points: 10, duration: 60 * 60, failClosed: true },
};

/**
 * The key an email-keyed limit counts under: the endpoints trim and lowercase
 * the submitted address, so the account's stored one is normalized the same
 * way before it is looked up.
 */
function emailKey(email: string): string {
    return email.trim().toLowerCase();
}

const TABLE_NAME = "rate_limits";

export class RateLimitService implements IRateLimitService {

    private readonly limiters: Record<RateLimitAction, RateLimiterPostgres>;
    private readonly rateLimitViolationRepository: IRateLimitViolationRepository;

    constructor({ rateLimitViolationRepository }: RateLimitServiceDependencies) {
        this.rateLimitViolationRepository = rateLimitViolationRepository;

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

    async consume(action: RateLimitAction, key: string, sourceIp?: string): Promise<RateLimitOutcome> {
        try {
            await this.limiters[action].consume(key, 1);
            return { Allowed: true, RetryAfterSeconds: 0 };
        } catch (rejected) {
            // rate-limiter-flexible rejects with a RateLimiterRes when the limit
            // is hit, but with an Error when the store itself fails.
            if (rejected instanceof Error) {
                // A guard on a password guess refuses while it cannot count.
                if (LIMITS[action].failClosed) {
                    logServerError(`RateLimitService: '${action}' limiter error, refusing request`, rejected);
                    return { Allowed: false, RetryAfterSeconds: 60 };
                }
                // Otherwise fail open: a limiter/storage outage must never
                // block a legitimate password-reset or verification email.
                logServerError(`RateLimitService: '${action}' limiter error, allowing request`, rejected);
                return { Allowed: true, RetryAfterSeconds: 0 };
            }

            this.recordViolation(action, key, sourceIp);

            const msBeforeNext = (rejected as { msBeforeNext?: number }).msBeforeNext ?? 0;
            return { Allowed: false, RetryAfterSeconds: Math.max(1, Math.ceil(msBeforeNext / 1000)) };
        }
    }

    async deleteAccountViolations(userId: number, email: string): Promise<void> {
        await this.rateLimitViolationRepository.deleteViolationsByKeys([
            { keyType: "user", key: String(userId) },
            { keyType: "email", key: emailKey(email) },
        ]);
    }

    async clearAccountLimits(userId: number, email: string): Promise<void> {
        const keys: Record<RateLimitKeyType, string | null> = { user: String(userId), email: emailKey(email), ip: null };

        await Promise.all((Object.keys(LIMITS) as RateLimitAction[]).map(async (action) => {
            const key = keys[LIMITS[action].keyType];
            if (key === null) return;
            try {
                await this.limiters[action].delete(key);
            } catch (error) {
                logServerError(`RateLimitService: failed to clear the '${action}' counter of a deleted account`, error);
            }
        }));
    }

    /**
     * Fold the rejection into the violation log without waiting for it. The
     * caller is already being turned away, so the write can add neither latency
     * nor a new failure mode: a broken log must not turn a 200 into a 500, and
     * it must not change `consume`'s fail-open behaviour either.
     *
     * The row is keyed by the limit window, not by the request, so a flood that
     * keeps hitting an exhausted limit bumps one row's `attempts` instead of
     * appending forever.
     */
    private recordViolation(action: RateLimitAction, key: string, sourceIp: string | undefined): void {
        try {
            const now = Date.now();
            const windowMs = LIMITS[action].duration * 1000;

            const promise = this.rateLimitViolationRepository.recordViolation({
                action: action,
                key: key,
                key_type: LIMITS[action].keyType,
                // ip-keyed limits carry the address in the key itself; the rest
                // only know it when the endpoint bothered to pass it along.
                source_ip: sourceIp ?? (LIMITS[action].keyType === "ip" ? key : null),
                // Fixed calendar-independent buckets: every rejection in the
                // same period lands on the same row without the writer needing
                // to know when the limiter's own window actually started.
                window_start: Math.floor(now / windowMs) * windowMs,
                first_seen_at: now,
                occurred_at: now,
            });

            void Promise.resolve(promise).catch((error) => {
                logServerError(`RateLimitService: failed to log a '${action}' violation`, error);
            });
        } catch (error) {
            logServerError(`RateLimitService: failed to log a '${action}' violation`, error);
        }
    }
}
