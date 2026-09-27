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
    /** Epoch ms `occurred_at` of the event. */
    subscription_updated_at: number;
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

    getUserById(userId: number): Promise<User | null>;

    getUserByEmail(email: string): Promise<User | null>;

    getUsersByEmailOrGoogleId(email: string, googleId: string): Promise<User[]>;

    getUserByGoogleId(googleId: string): Promise<User | null>;

    getUsersByEmailOrAppleId(email: string, appleId: string): Promise<User[]>;

    getUserByAppleId(appleId: string): Promise<User | null>;

    /**
     * Just the suspension column, so the check `authorizeRequest` runs on every
     * session-authenticated request doesn't pull the password hash with it.
     * Null both when the user isn't suspended and when there is no such user.
     */
    getSuspensionByUserId(userId: number): Promise<number | null>;

    getOtherUserByEmail(email: string, excludeUserId: number): Promise<User[]>;

    updateUserProfile(
        userId: number,
        fields: Pick<User, "username" | "email" | "email_verified">,
    ): Promise<boolean>;

    updateUserGoogleId(userId: number, googleId: string | null): Promise<boolean>;

    tryClaimGoogleId(userId: number, googleId: string): Promise<boolean>;

    updateUserAppleId(userId: number, appleId: string | null): Promise<boolean>;

    tryClaimAppleId(userId: number, appleId: string): Promise<boolean>;

    setEmailVerified(userId: number, verified: boolean): Promise<boolean>;

    updatePassword(userId: number, password: string): Promise<boolean>;

    deleteUserById(userId: number): Promise<boolean>;

    /** The account a billing subscription id is attached to, if any. */
    getUserByBillingSubscriptionId(subscriptionId: string): Promise<User | null>;

    /**
     * Store the state a billing webhook event reports, unless the account has
     * already applied a newer event. The comparison and the write are one
     * statement, so two deliveries racing each other cannot both win.
     *
     * An event about a subscription other than the one the account tracks
     * takes over only when `mayReplaceSubscription` is true — the caller
     * passes it for a status the provider still bills — so an old
     * subscription's cancellation cannot unseat the current one.
     *
     * An event that loses on age can still raise `paid_through` when it names
     * the tracked subscription: a cancellation with no period delivered ahead
     * of the activation that had one must not lose that date.
     *
     * Returns false when the status was not applied (the event was older, the
     * subscription was not allowed to take over, or the user does not exist).
     */
    applySubscriptionEvent(userId: number, state: SubscriptionEventState, mayReplaceSubscription: boolean): Promise<boolean>;
}
