import type { User } from "~~/shared/types/repository/User";
import type { SubscriptionStatus } from "~~/shared/types/SubscriptionStatus";

/** The values needed to create a user (password/google_id/apple_id are optional auth methods). */
export type CreateUserInput = {
    username: string;
    email: string;
    email_verified: boolean;
    password?: string | null;
    google_id?: string | null;
    apple_id?: string | null;
};

/** The subscription state one billing webhook event reports, ready to store. */
export type SubscriptionEventState = {
    subscription_status: SubscriptionStatus;
    /**
     * The end of the billing period the event carries, or null when it has
     * none (a canceled or paused subscription). The stored value only ever
     * moves later: a null leaves it alone, because the customer has still
     * paid up to it, and an earlier date never pulls it back.
     */
    paid_through: number | null;
    billing_customer_id: string;
    billing_subscription_id: string;
    /** Epoch ms the provider created the subscription. */
    billing_subscription_created_at: number;
    /** Epoch ms a scheduled cancellation takes effect, or null when none is. */
    subscription_cancels_at: number | null;
    /** Epoch ms a paused subscription is scheduled to resume, or null. */
    subscription_resumes_at: number | null;
    /** Epoch microseconds `occurred_at` of the event (see the schema). */
    subscription_updated_at: number;
};

/**
 * A complimentary plan to store on an account (see the `complimentary_*`
 * columns in the schema). Replaces whatever comp the account held.
 */
export type ComplimentaryGrant = {
    /** Epoch ms the comp is granted. */
    complimentary_since: number;
    /** Epoch ms it ends, later than `complimentary_since`, or null for never. */
    complimentary_until: number | null;
    complimentary_reason: string;
};

/** A users-table uniqueness conflict that callers may safely handle. */
export class UserIdentityConflictError extends Error {
    constructor(options?: ErrorOptions) {
        super("User identity is already claimed", options);
        this.name = "UserIdentityConflictError";
    }
}

export interface IUserRepository {

    createUser(user: CreateUserInput): Promise<number>;

    /** True once at least one account exists, however it was created. */
    hasAnyUser(): Promise<boolean>;

    /**
     * Serializes "is the instance still empty?" against the insert that
     * answers it. Takes a transaction-scoped advisory lock, so it must be
     * called inside an open transaction; the lock is released with it. A
     * second caller blocks here until the first has committed, and then sees
     * that account when it asks `hasAnyUser`.
     */
    lockFirstAccountGate(): Promise<void>;

    /**
     * Per-account transaction-scoped advisory lock that serializes auth-token
     * issuance, email-change token invalidation, and account-deletion proof
     * verification. Must be called inside an open transaction; released on
     * commit or rollback.
     *
     * Lock order relative to other per-account locks:
     * `day_cache` → `settings` → `flows` → `user_auth_tokens` → token tables → `users`.
     */
    lockUserAuthTokens(userId: number): Promise<void>;

    getUserById(userId: number): Promise<User | null>;

    /**
     * Looks up an account by canonicalized email (trimmed and case-folded).
     * While legacy rows may still collide by case or surrounding whitespace
     * (before the follow-up case-insensitive unique index migration), this
     * deterministically prefers a verified account first (`email_verified DESC`),
     * then the earliest-created account (`id ASC`).
     */
    getUserByEmail(email: string): Promise<User | null>;

    /**
     * Returns every account matching canonicalized email (trimmed and
     * case-folded), ordered by `email_verified DESC, id ASC`. Used by
     * administrative tooling that must refuse or explicitly disambiguate
     * legacy case collisions rather than silently acting on one row.
     */
    getUsersByEmail(email: string): Promise<User[]>;

    /** Matches by canonicalized email or exact Google id, ordered by `id ASC`. */
    getUsersByEmailOrGoogleId(email: string, googleId: string): Promise<User[]>;

    getUserByGoogleId(googleId: string): Promise<User | null>;

    /** Matches by canonicalized email or exact Apple id, ordered by `id ASC`. */
    getUsersByEmailOrAppleId(email: string, appleId: string): Promise<User[]>;

    getUserByAppleId(appleId: string): Promise<User | null>;

    /**
     * Just the suspension column, so the check `authorizeRequest` runs on every
     * session-authenticated request doesn't pull the password hash with it.
     * Null when there is no such user; `suspended_until` null when the user
     * isn't suspended.
     */
    getAccountStateByUserId(userId: number): Promise<{ suspended_until: number | null; session_version: number } | null>;

    /** Other accounts matching canonicalized email, ordered by `id ASC`. */
    getOtherUserByEmail(email: string, excludeUserId: number): Promise<User[]>;

    /**
     * Read the account and lock its row until the transaction ends, so a
     * caller can check it is still what an earlier read decided from. The
     * comparison happens in code: a password hash is never a query parameter,
     * which a database error message would repeat into the logs.
     */
    getUserByIdForUpdate(userId: number): Promise<User | null>;

    /**
     * Write the given profile fields; those left out keep their stored values.
     * "email_taken" when the new address belongs to another account (the
     * unique index), instead of a database error.
     */
    updateUserProfile(
        userId: number,
        fields: Partial<Pick<User, "username" | "email" | "email_verified">>,
    ): Promise<"updated" | "email_taken">;

    /**
     * Atomically clears `google_id` only while it is currently set AND another
     * sign-in method (`password` or `apple_id`) remains on the row (ACC-15).
     * Returns true when a row was updated.
     */
    unlinkGoogleIdIfOtherMethodExists(userId: number): Promise<boolean>;

    /**
     * Sets `google_id` on the user only while it is still empty. With
     * `verifiedEmail`, also only while the account still has that address and
     * it is verified: the implicit email link at sign-in checks both before
     * the claim, and they can change in between. With `sessionVersion`, also
     * only while the account is still at that session version (#287): a link
     * asked for by a session a password reset is ending waits for the reset's
     * row lock and then claims nothing, so it cannot undo the reset's unlink.
     */
    tryClaimGoogleId(userId: number, googleId: string, verifiedEmail?: string, sessionVersion?: number): Promise<boolean>;

    /**
     * Atomically clears `apple_id` only while it is currently set AND another
     * sign-in method (`password` or `google_id`) remains on the row (ACC-15).
     * Returns true when a row was updated.
     */
    unlinkAppleIdIfOtherMethodExists(userId: number): Promise<boolean>;

    /** The Apple twin of `tryClaimGoogleId`, with the same `verifiedEmail` and `sessionVersion` rules. */
    tryClaimAppleId(userId: number, appleId: string, verifiedEmail?: string, sessionVersion?: number): Promise<boolean>;

    /**
     * Mark the account's email verified, but only while it is still `email`
     * (the address a verification link was sent to). One conditional UPDATE,
     * so an email change committed in between makes it match no row. True
     * when a row was updated. Surrounding whitespace and letter case are
     * ignored on both sides, as a settings save ignores them when deciding
     * whether the address changed.
     */
    verifyEmailIfCurrent(userId: number, email: string): Promise<boolean>;

    /**
     * A completed password reset (#287): store the new hash, mark the address
     * verified (the reset link proved the mailbox, as a verification link
     * would) and raise `session_version`, which ends every session signed in
     * before it. When the address was not verified until now, it also unlinks
     * Google and Apple: a squatter who created the account could have linked
     * their own. Returns the new session version, or null when the account
     * no longer exists.
     */
    resetPassword(userId: number, password: string): Promise<number | null>;

    /**
     * An in-app password change (#287): store the new hash and raise
     * `session_version`, but only while the stored hash is still
     * `currentPassword`, the one the caller verified. One conditional UPDATE,
     * so a reset or another change committed in between makes it match no
     * row. Returns the new session version, or null when nothing was updated.
     */
    changePassword(userId: number, currentPassword: string, newPassword: string): Promise<number | null>;

    /**
     * Raise `session_version` and nothing else, which ends every session
     * signed in before it (#287). Used when the owner cancels an email change
     * from the notice sent to their old address (#319): that link says the
     * change was not theirs, so whoever asked for it must not stay signed in.
     * Returns the new session version, or null when the account is gone.
     */
    endSessions(userId: number): Promise<number | null>;

    deleteUserById(userId: number): Promise<boolean>;

    /** The account a billing subscription id is attached to, if any. */
    getUserByBillingSubscriptionId(subscriptionId: string): Promise<User | null>;

    /**
     * Store the state a billing webhook event reports. The account tracks one
     * subscription, and the decision and the write are one statement, so two
     * deliveries racing each other cannot both win:
     *
     * - an event about the tracked subscription (or the first ever) applies
     *   only when it is newer than the last one applied;
     * - an event about another subscription takes the account over only when
     *   the provider created that subscription later than the tracked one,
     *   whatever its status — so a new subscription's cancellation delivered
     *   ahead of its activation still lands, and an old subscription's events
     *   never unseat the new one.
     *
     * An event that loses on age can still raise `paid_through` when it names
     * the tracked subscription: a cancellation with no period delivered ahead
     * of the activation that had one must not lose that date.
     *
     * Returns false when the status was not applied: the event lost on age or
     * on creation time, the subscription already belongs to another account,
     * or the user does not exist.
     */
    applySubscriptionEvent(userId: number, state: SubscriptionEventState): Promise<boolean>;

    /**
     * Record the provider's customer for `email` as this account's. False,
     * and nothing stored, unless the account still holds that address,
     * verified, has claimed no other customer, and no other account has
     * claimed this one.
     */
    claimCheckoutCustomer(userId: number, customerId: string, email: string): Promise<boolean>;

    /**
     * Replace the account's checkout transaction, but only while it is still
     * `previous`, so of two checkouts opened at once one is stored and the
     * other learns it lost. False then, and when the account is gone.
     */
    replaceCheckoutTransaction(userId: number, previous: string | null, next: string): Promise<boolean>;

    /**
     * Store a complimentary plan on the account, replacing any it held.
     * Touches only the `complimentary_*` columns, never the subscription
     * state. False when there is no such user.
     */
    setComplimentary(userId: number, grant: ComplimentaryGrant): Promise<boolean>;

    /** Remove the account's complimentary plan. False when it had none. */
    clearComplimentary(userId: number): Promise<boolean>;

    /**
     * Give every account that does not already hold an open-ended comp one
     * that starts at `since` and never ends — the billing-launch grandfathering.
     * An account with an open-ended comp keeps its own date and reason; one with
     * a time-limited comp, lapsed or not, has it replaced. Returns how many
     * accounts changed.
     */
    grantOpenEndedComplimentaryToAll(since: number, reason: string): Promise<number>;
}
