import { eq, and, or, not, isNull, isNotNull, lt, asc, desc, sql } from "drizzle-orm";
import { getDb } from "~~/shared/db";
import { users } from "~~/shared/db/schema";
import {
    UserIdentityConflictError,
    type IUserRepository,
    type CreateUserInput,
    type SubscriptionEventState,
    type ComplimentaryGrant,
} from "./interfaces/IUserRepository";
import type { User } from "~~/shared/types/repository/User";
import { JS_TRIM_CHARS, normalizeEmail } from "~~/shared/utils/email";
import { isUniqueViolation } from "./isUniqueViolation";

/**
 * Canonicalized email predicate matching `normalizeEmail()` in JS for the full
 * ECMAScript `.trim()` whitespace set and ASCII case-folding (`COLLATE "C"`),
 * so legacy rows stored with mixed case, non-ASCII characters, or surrounding
 * ASCII/Unicode whitespace always agree between JS and PostgreSQL before the
 * follow-up case-insensitive unique index migration.
 */
function normalizedEmailMatch(email: string) {
    const normalized = normalizeEmail(email);
    return sql`lower(btrim(${users.email}, ${JS_TRIM_CHARS}) COLLATE "C") = ${normalized}`;
}

/**
 * Extra condition for a provider claim a signed-in session asked for: the
 * account must still be at the session version that session was stamped with
 * (#287). Under READ COMMITTED an UPDATE that waited on a password reset's
 * row lock re-checks this against the reset's row, so it claims nothing.
 */
function stillAtVersion(sessionVersion: number | undefined) {
    return sessionVersion === undefined ? [] : [eq(users.session_version, sessionVersion)];
}

/**
 * Extra conditions for a provider claim made because of an email match: the
 * account must still hold that address, verified, when the row is written.
 */
function stillVerifiedAs(email: string | undefined) {
    return email === undefined ? [] : [normalizedEmailMatch(email), eq(users.email_verified, true)];
}

/**
 * The advisory-lock key for the first-account gate. Distinct from the one
 * `shared/db/migrate.ts` holds during boot, which is session-level on its own
 * connection and never contends with this one.
 */
const FIRST_ACCOUNT_LOCK_ID = 827364502;
/**
 * Namespace key for per-account auth-token serialization (paired with `userId`
 * in two-key `pg_advisory_xact_lock`). Distinct from `DayRecordRepository`'s
 * cache lock namespace (`1145133394`).
 */
const AUTH_TOKENS_LOCK_NAMESPACE = 1145133395;

export class UserRepository implements IUserRepository {

    async createUser(user: CreateUserInput): Promise<number> {
        try {
            const inserted = await getDb()
                .insert(users)
                .values({ ...user, email: normalizeEmail(user.email) })
                .returning({ id: users.id });

            return inserted[0]!.id;
        } catch (error) {
            if (isUniqueViolation(error)) {
                throw new UserIdentityConflictError({ cause: error });
            }

            throw error;
        }
    }

    async hasAnyUser(): Promise<boolean> {
        const result = await getDb()
            .select({ id: users.id })
            .from(users)
            .limit(1);

        return result.length > 0;
    }

    async lockFirstAccountGate(): Promise<void> {
        await getDb().execute(sql`SELECT pg_advisory_xact_lock(${FIRST_ACCOUNT_LOCK_ID})`);
    }

    async lockUserAuthTokens(userId: number): Promise<void> {
        await getDb().execute(sql`SELECT pg_advisory_xact_lock(${AUTH_TOKENS_LOCK_NAMESPACE}, ${userId})`);
    }

    async getUserByIdForUpdate(userId: number): Promise<User | null> {
        const result = await getDb()
            .select()
            .from(users)
            .where(eq(users.id, userId))
            .for("update");

        return result[0] ?? null;
    }

    async getUserById(userId: number): Promise<User | null> {
        const result = await getDb()
            .select()
            .from(users)
            .where(eq(users.id, userId));

        return result.length > 0 ? result[0]! : null;
    }

    async getUserByEmail(email: string): Promise<User | null> {
        const result = await getDb()
            .select()
            .from(users)
            .where(normalizedEmailMatch(email))
            .orderBy(desc(users.email_verified), asc(users.id))
            .limit(1);

        return result[0] ?? null;
    }

    async getUsersByEmail(email: string): Promise<User[]> {
        return await getDb()
            .select()
            .from(users)
            .where(normalizedEmailMatch(email))
            .orderBy(desc(users.email_verified), asc(users.id));
    }

    async getUsersByEmailOrGoogleId(email: string, googleId: string): Promise<User[]> {
        return await getDb()
            .select()
            .from(users)
            .where(
                or(
                    normalizedEmailMatch(email),
                    eq(users.google_id, googleId),
                ),
            )
            .orderBy(asc(users.id));
    }

    async getUserByGoogleId(googleId: string): Promise<User | null> {
        const result = await getDb()
            .select()
            .from(users)
            .where(eq(users.google_id, googleId));

        return result.length > 0 ? result[0]! : null;
    }

    async getUsersByEmailOrAppleId(email: string, appleId: string): Promise<User[]> {
        return await getDb()
            .select()
            .from(users)
            .where(
                or(
                    normalizedEmailMatch(email),
                    eq(users.apple_id, appleId),
                ),
            )
            .orderBy(asc(users.id));
    }

    async getUserByAppleId(appleId: string): Promise<User | null> {
        const result = await getDb()
            .select()
            .from(users)
            .where(eq(users.apple_id, appleId));

        return result.length > 0 ? result[0]! : null;
    }

    async getAccountStateByUserId(userId: number): Promise<{ suspended_until: number | null; session_version: number } | null> {
        const result = await getDb()
            .select({ suspended_until: users.suspended_until, session_version: users.session_version })
            .from(users)
            .where(eq(users.id, userId));

        return result[0] ?? null;
    }

    async getOtherUserByEmail(email: string, excludeUserId: number): Promise<User[]> {
        return await getDb()
            .select()
            .from(users)
            .where(
                and(
                    normalizedEmailMatch(email),
                    not(eq(users.id, excludeUserId)),
                ),
            )
            .orderBy(asc(users.id));
    }

    async updateUserProfile(
        userId: number,
        fields: Partial<Pick<User, "username" | "email" | "email_verified">>,
    ): Promise<"updated" | "email_taken"> {
        const normalizedFields = fields.email !== undefined
            ? { ...fields, email: normalizeEmail(fields.email) }
            : fields;
        try {
            await getDb()
                .update(users)
                .set(normalizedFields)
                .where(eq(users.id, userId));

            return "updated";
        } catch (error) {
            if (isUniqueViolation(error)) return "email_taken";
            throw error;
        }
    }

    async unlinkGoogleIdIfOtherMethodExists(userId: number): Promise<boolean> {
        const updated = await getDb()
            .update(users)
            .set({ google_id: null })
            .where(
                and(
                    eq(users.id, userId),
                    isNotNull(users.google_id),
                    or(isNotNull(users.password), isNotNull(users.apple_id)),
                ),
            )
            .returning({ id: users.id });

        return updated.length > 0;
    }

    async tryClaimGoogleId(userId: number, googleId: string, verifiedEmail?: string, sessionVersion?: number): Promise<boolean> {
        try {
            const updated = await getDb()
                .update(users)
                .set({ google_id: googleId })
                .where(and(eq(users.id, userId), isNull(users.google_id), ...stillVerifiedAs(verifiedEmail), ...stillAtVersion(sessionVersion)))
                .returning({ id: users.id });

            return updated.length > 0;
        } catch (error) {
            // The unique constraint is the final guard when two requests pass
            // the ownership read concurrently. Keep that expected race out of
            // the endpoint and report it as a controlled linking conflict.
            if (isUniqueViolation(error)) {
                return false;
            }

            throw error;
        }
    }

    async unlinkAppleIdIfOtherMethodExists(userId: number): Promise<boolean> {
        const updated = await getDb()
            .update(users)
            .set({ apple_id: null })
            .where(
                and(
                    eq(users.id, userId),
                    isNotNull(users.apple_id),
                    or(isNotNull(users.password), isNotNull(users.google_id)),
                ),
            )
            .returning({ id: users.id });

        return updated.length > 0;
    }

    async tryClaimAppleId(userId: number, appleId: string, verifiedEmail?: string, sessionVersion?: number): Promise<boolean> {
        try {
            const updated = await getDb()
                .update(users)
                .set({ apple_id: appleId })
                .where(and(eq(users.id, userId), isNull(users.apple_id), ...stillVerifiedAs(verifiedEmail), ...stillAtVersion(sessionVersion)))
                .returning({ id: users.id });

            return updated.length > 0;
        } catch (error) {
            if (isUniqueViolation(error)) {
                return false;
            }

            throw error;
        }
    }

    async verifyEmailIfCurrent(userId: number, email: string): Promise<boolean> {
        const updated = await getDb()
            .update(users)
            .set({ email_verified: true })
            // Trimmed and case-folded on both sides, as a settings save compares
            // them: a save that only trims or changes letter case on a legacy
            // address keeps the same mailbox, so a link sent to the earlier
            // spelling still verifies it (REC-5, #284).
            .where(and(eq(users.id, userId), normalizedEmailMatch(email)))
            .returning({ id: users.id });

        return updated.length > 0;
    }

    async resetPassword(userId: number, password: string): Promise<number | null> {
        const result = await getDb()
            .update(users)
            .set({
                password: password,
                email_verified: true,
                session_version: sql`${users.session_version} + 1`,
                // A reset that verifies the address takes the account back
                // from whoever created it with someone else's address, so it
                // also drops the Google or Apple sign-in they may have linked.
                // An owner whose address was already verified keeps theirs.
                // (SET expressions read the row as it was before the update.)
                google_id: sql`CASE WHEN ${users.email_verified} THEN ${users.google_id} ELSE NULL END`,
                apple_id: sql`CASE WHEN ${users.email_verified} THEN ${users.apple_id} ELSE NULL END`,
            })
            .where(eq(users.id, userId))
            .returning({ session_version: users.session_version });

        return result[0]?.session_version ?? null;
    }

    async changePassword(userId: number, currentPassword: string, newPassword: string): Promise<number | null> {
        const result = await getDb()
            .update(users)
            .set({
                password: newPassword,
                session_version: sql`${users.session_version} + 1`,
            })
            .where(and(eq(users.id, userId), eq(users.password, currentPassword)))
            .returning({ session_version: users.session_version });

        return result[0]?.session_version ?? null;
    }

    async endSessions(userId: number): Promise<number | null> {
        const result = await getDb()
            .update(users)
            .set({ session_version: sql`${users.session_version} + 1` })
            .where(eq(users.id, userId))
            .returning({ session_version: users.session_version });

        return result[0]?.session_version ?? null;
    }

    async deleteUserById(userId: number): Promise<boolean> {
        await getDb()
            .delete(users)
            .where(eq(users.id, userId));

        return true;
    }

    async getUserByBillingSubscriptionId(subscriptionId: string): Promise<User | null> {
        const result = await getDb()
            .select()
            .from(users)
            .where(eq(users.billing_subscription_id, subscriptionId));

        return result.length > 0 ? result[0]! : null;
    }

    async applySubscriptionEvent(userId: number, state: SubscriptionEventState): Promise<boolean> {
        // GREATEST ignores a null, so a period-less event keeps the stored
        // date and no event can move it earlier.
        const laterPaidThrough = sql`GREATEST(${users.paid_through}, ${state.paid_through})`;

        // `or` is typed as possibly undefined (for an empty argument list),
        // which `not` refuses; with two operands it never is.
        const isTrackedSubscription = or(
            isNull(users.billing_subscription_id),
            eq(users.billing_subscription_id, state.billing_subscription_id),
        )!;
        const isNewerEvent = or(
            isNull(users.subscription_updated_at),
            lt(users.subscription_updated_at, state.subscription_updated_at),
        );
        const isNewerSubscription = or(
            isNull(users.billing_subscription_created_at),
            lt(users.billing_subscription_created_at, state.billing_subscription_created_at),
        );

        let updated: { id: number }[];
        try {
            updated = await getDb()
                .update(users)
                .set({
                    subscription_status: state.subscription_status,
                    paid_through: laterPaidThrough,
                    billing_customer_id: state.billing_customer_id,
                    billing_subscription_id: state.billing_subscription_id,
                    billing_subscription_created_at: state.billing_subscription_created_at,
                    subscription_cancels_at: state.subscription_cancels_at,
                    subscription_resumes_at: state.subscription_resumes_at,
                    subscription_updated_at: state.subscription_updated_at,
                })
                .where(
                    and(
                        eq(users.id, userId),
                        or(
                            and(isTrackedSubscription, isNewerEvent),
                            and(not(isTrackedSubscription), isNewerSubscription),
                        ),
                    ),
                )
                .returning({ id: users.id });
        } catch (error) {
            // The subscription already belongs to another account; the unique
            // index is what keeps that true under concurrent deliveries.
            if (isUniqueViolation(error)) return false;
            throw error;
        }

        if (updated.length > 0) return true;

        if (state.paid_through !== null) {
            await getDb()
                .update(users)
                .set({ paid_through: laterPaidThrough })
                .where(and(eq(users.id, userId), eq(users.billing_subscription_id, state.billing_subscription_id)));
        }

        return false;
    }

    async claimCheckoutCustomer(userId: number, customerId: string, email: string): Promise<boolean> {
        try {
            const result = await getDb()
                .update(users)
                .set({ billing_checkout_customer_id: customerId })
                .where(
                    and(
                        eq(users.id, userId),
                        or(isNull(users.billing_checkout_customer_id), eq(users.billing_checkout_customer_id, customerId)),
                        ...stillVerifiedAs(email),
                    ),
                )
                .returning({ id: users.id });

            return result.length > 0;
        } catch (error) {
            if (isUniqueViolation(error)) return false;
            throw error;
        }
    }

    async replaceCheckoutTransaction(userId: number, previous: string | null, next: string): Promise<boolean> {
        const result = await getDb()
            .update(users)
            .set({ billing_checkout_transaction_id: next })
            .where(
                and(
                    eq(users.id, userId),
                    previous === null
                        ? isNull(users.billing_checkout_transaction_id)
                        : eq(users.billing_checkout_transaction_id, previous),
                ),
            )
            .returning({ id: users.id });

        return result.length > 0;
    }

    async setComplimentary(userId: number, grant: ComplimentaryGrant): Promise<boolean> {
        const updated = await getDb()
            .update(users)
            .set({
                complimentary_since: grant.complimentary_since,
                complimentary_until: grant.complimentary_until,
                complimentary_reason: grant.complimentary_reason,
            })
            .where(eq(users.id, userId))
            .returning({ id: users.id });

        return updated.length > 0;
    }

    async clearComplimentary(userId: number): Promise<boolean> {
        const updated = await getDb()
            .update(users)
            .set({ complimentary_since: null, complimentary_until: null, complimentary_reason: null })
            .where(and(eq(users.id, userId), isNotNull(users.complimentary_since)))
            .returning({ id: users.id });

        return updated.length > 0;
    }

    async grantOpenEndedComplimentaryToAll(since: number, reason: string): Promise<number> {
        const updated = await getDb()
            .update(users)
            .set({ complimentary_since: since, complimentary_until: null, complimentary_reason: reason })
            .where(or(isNull(users.complimentary_since), isNotNull(users.complimentary_until)))
            .returning({ id: users.id });

        return updated.length;
    }
}
