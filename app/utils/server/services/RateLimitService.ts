import { logServerError } from "~~/shared/server/errorLog";
import { normalizeEmail } from "~~/shared/utils/email";
import { RateLimiterPostgres } from "rate-limiter-flexible";
import { db } from "~~/shared/db";
import type {
    IRateLimitService,
    RateLimitAction,
    RateLimitOutcome,
} from "./interfaces/IRateLimitService";
import type { IRateLimitViolationRepository } from "../repositories/interfaces/IRateLimitViolationRepository";
import type { RateLimitKeyType } from "~~/shared/types/repository/RateLimitViolation";
import { rateLimitIpKey, sha256Hex } from "../rateLimitKeys";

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
        /**
         * Count the key per source address (its IPv4 address or IPv6 /64), so
         * one client spending the budget leaves everyone else's intact.
         */
        perSourceIp?: true;
    }
> = {
    forgotPasswordIp: { keyPrefix: "fp_ip", keyType: "ip", points: 10, duration: 60 * 60 },
    // Inbox spam is what the per-email limits stop. Per address and email the
    // limit is the old one; the email-only backstop is higher, so a stranger
    // spending it from one address no longer stops the owner's own reset
    // email (#286, SEC-13), while ten an hour from many addresses is still
    // all an inbox can receive.
    forgotPasswordEmailIp: { keyPrefix: "fp_eip", keyType: "email", points: 3, duration: 60 * 60, perSourceIp: true },
    forgotPasswordEmail: { keyPrefix: "fp_email", keyType: "email", points: 10, duration: 60 * 60 },
    // "Verify Email" and an email change's confirmation (#319) share one
    // budget: both mail an address the account names.
    verificationEmail: { keyPrefix: "verify", keyType: "user", points: 5, duration: 60 * 60 },
    passwordResetEmail: { keyPrefix: "reset", keyType: "user", points: 5, duration: 60 * 60 },
    accountDeletionEmail: { keyPrefix: "delete", keyType: "user", points: 5, duration: 60 * 60 },
    // Password sign-in, native and web, fails closed: a guess the store cannot
    // count is the thing to prevent, and signing in needs the database anyway.
    deviceTokenIp: { keyPrefix: "dt_ip", keyType: "ip", points: 10, duration: 60 * 60, failClosed: true },
    deviceTokenEmailIp: { keyPrefix: "dt_eip", keyType: "email", points: 5, duration: 60 * 60, failClosed: true, perSourceIp: true },
    deviceTokenEmail: { keyPrefix: "dt_email", keyType: "email", points: 50, duration: 60 * 60, failClosed: true },
    appleAuthIp: { keyPrefix: "ap_ip", keyType: "ip", points: 20, duration: 60 * 60 },
    // Signup is the only unauthenticated account-creating endpoint, and the
    // native path deliberately carries no CAPTCHA, so this limit — not
    // Turnstile — is the actual ceiling on bulk account creation. Deliberately
    // low: a household behind one NAT will never make five accounts an hour.
    signupIp: { keyPrefix: "su_ip", keyType: "ip", points: 5, duration: 60 * 60 },
    // Web session login, mirroring the device-token limits: per IP for
    // credential stuffing, per email and address for targeted guessing, and a
    // per-email backstop ten times looser for guessing spread over many
    // addresses. The tight limit is per address so that a stranger who knows
    // the email cannot lock the owner out of password sign-in by spending it
    // (#286, SEC-13); locking them out now takes the backstop, a hundred
    // attempts an hour, at most ten from any one address.
    loginIp: { keyPrefix: "li_ip", keyType: "ip", points: 20, duration: 60 * 60, failClosed: true },
    loginEmailIp: { keyPrefix: "li_eip", keyType: "email", points: 10, duration: 60 * 60, failClosed: true, perSourceIp: true },
    loginEmail: { keyPrefix: "li_email", keyType: "email", points: 100, duration: 60 * 60, failClosed: true },
    completeResetPasswordIp: { keyPrefix: "crp_ip", keyType: "ip", points: 10, duration: 60 * 60 },
    // Each lookup is a database read on an unauthenticated request; a person
    // follows their link once or twice. Verification links and both
    // email-change links (#319) share it.
    completeVerificationIp: { keyPrefix: "cv_ip", keyType: "ip", points: 20, duration: 60 * 60 },
    // A full-history export reads every row the account owns and, for CSV,
    // compresses it, so it is the most expensive read there is. Generous for
    // a person or a nightly backup job, both formats counted together; a
    // loop requesting it back to back is what this stops.
    dataExport: { keyPrefix: "export", keyType: "user", points: 20, duration: 60 * 60 },
    // A Toggl import preview or commit parses up to 16 MiB of CSV; a commit
    // writes up to 100,000 entries in one transaction.
    dataImport: { keyPrefix: "import", keyType: "user", points: 60, duration: 60 * 60 },
    // Opening a checkout or the customer portal (#133). Each one makes a few
    // calls to Paddle, whose own limit is shared by the whole instance.
    billingSession: { keyPrefix: "bill", keyType: "user", points: 30, duration: 60 * 60 },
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
    // The current password an in-app password change re-enters (#287). Its
    // own budget, for the same reason as the deletion proof's.
    passwordChange: { keyPrefix: "pwc", keyType: "user", points: 10, duration: 60 * 60, failClosed: true },
    // Approving a client (the browser extension's sign-in) writes a code row;
    // a person connects a handful of browsers, not dozens an hour.
    clientAuthorize: { keyPrefix: "ca", keyType: "user", points: 20, duration: 60 * 60 },
    // Trading a code for an API key is unauthenticated. A code is 256 random
    // bits and spent by its first attempt, so this bounds load, not guessing;
    // it fails closed like the other credential endpoints.
    clientTokenIp: { keyPrefix: "ct_ip", keyType: "ip", points: 30, duration: 60 * 60, failClosed: true },
    // The OAuth endpoints behind `/mcp`. Hosted assistants (ChatGPT, Claude)
    // call from a few shared addresses on behalf of everyone who uses them, so
    // these are far looser than the other credential limits. Codes and tokens
    // are 256 random bits: the limits bound load and rows, not guessing.
    oauthRegisterIp: { keyPrefix: "or_ip", keyType: "ip", points: 200, duration: 60 * 60 },
    oauthTokenIp: { keyPrefix: "ot_ip", keyType: "ip", points: 3000, duration: 60 * 60 },
};

/**
 * The email keys a rate-limit record for `email` could have been stored under:
 * the current canonical key (`normalizeEmail`, ASCII case-folded) plus the
 * historical `trim().toLowerCase()` key written before #284 when the two
 * differ (e.g. uppercase non-ASCII such as `JOSÉ@example.com`).
 */
function accountEmailKeys(email: string): string[] {
    const canonical = normalizeEmail(email);
    const historical = email.trim().toLowerCase();
    return historical !== canonical ? [canonical, historical] : [canonical];
}

const TABLE_NAME = "rate_limits";

/**
 * What the limiter stores for `key` (#286). IP keys count per address, an
 * IPv6 client per /64 (SEC-12). Email keys, and any key long enough to matter,
 * are stored as a SHA-256 digest: `rate_limits.key` is `varchar(255)` and the
 * limiter prepends its prefix, so a long enough email used to overflow the
 * column, make the store error and the limit fail open (SEC2-3). A digest is a
 * fixed 64 characters, and keeps addresses out of the table besides.
 */
function storeKey(action: RateLimitAction, key: string, sourceIp: string | undefined): string {
    const limit = LIMITS[action];
    let value = limit.keyType === "ip" ? rateLimitIpKey(key) : key;
    if (limit.perSourceIp) {
        value = `${value}\n${rateLimitIpKey(sourceIp ?? "unknown")}`;
    }
    return limit.keyType === "email" || value.length > 64 ? sha256Hex(value) : value;
}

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

        //
        // Every limiter shares that table, and rate-limiter-flexible starts a
        // five-minute sweep of rows expired an hour ago on each limiter unless
        // told otherwise. One sweep empties the whole table, so exactly one
        // limiter runs it (#286, SEC2-3).
        this.limiters = Object.fromEntries(
            (Object.keys(LIMITS) as RateLimitAction[]).map((action, index) => [
                action,
                new RateLimiterPostgres({
                    clearExpiredByTimeout: index === 0,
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
            await this.limiters[action].consume(storeKey(action, key, sourceIp), 1);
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
            ...accountEmailKeys(email).map((key) => ({ keyType: "email" as const, key })),
        ]);
    }

    async clearAccountLimits(userId: number, email: string): Promise<void> {
        const keys: Record<RateLimitKeyType, string[]> = {
            user: [String(userId)],
            email: accountEmailKeys(email),
            ip: [],
        };

        await Promise.all((Object.keys(LIMITS) as RateLimitAction[]).flatMap((action) => {
            // A per-email-and-address counter is stored under a digest that
            // includes the source address, which the account does not
            // record; it holds only a number and expires within the hour.
            if (LIMITS[action].perSourceIp) return [];
            return keys[LIMITS[action].keyType].map(async (key) => {
                try {
                    await this.limiters[action].delete(storeKey(action, key, undefined));
                } catch (error) {
                    logServerError(`RateLimitService: failed to clear the '${action}' counter of a deleted account`, error);
                }
            });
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
