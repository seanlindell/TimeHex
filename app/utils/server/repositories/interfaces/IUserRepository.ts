import type { User } from "~~/shared/types/repository/User";

/** The values needed to create a user (password/google_id/apple_id are optional auth methods). */
export type CreateUserInput = {
    username: string;
    email: string;
    email_verified: boolean;
    password?: string | null;
    google_id?: string | null;
    apple_id?: string | null;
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

    /**
     * The ids of accounts eligible for the stale-unverified sweep: still
     * unverified, no OAuth identity, and sent a verification email before
     * `sentBefore` (epoch ms). An account with no verification email
     * outstanding is never returned, however old it is. Longest-waiting first,
     * at most `limit` of them, so one sweep cannot try to delete an unbounded
     * number of accounts in a single pass.
     */
    getPurgeableUnverifiedUserIds(sentBefore: number, limit: number): Promise<number[]>;

    /**
     * Re-checks that same predicate for one account and locks the row
     * (`SELECT ... FOR UPDATE`) until the surrounding transaction ends, so an
     * account that verifies between the scan and the delete is not deleted.
     * False means the account is no longer eligible (or is already gone).
     */
    lockPurgeableUnverifiedUser(userId: number, sentBefore: number): Promise<boolean>;

    /**
     * Writes the profile fields. The repository also clears
     * `verification_email_sent_at` when the account is verified or its email
     * changed, so a purge window is never inherited from a mail sent to an
     * address the account no longer uses.
     */
    updateUserProfile(
        userId: number,
        fields: Pick<User, "username" | "email" | "email_verified">,
    ): Promise<boolean>;

    /**
     * The four provider writes below also clear `verification_email_sent_at`:
     * a linked account is exempt from the stale-unverified sweep, and a stamp
     * left in place would still be there, aged, the day the last provider is
     * unlinked. The account has to be mailed afresh before the clock restarts.
     */
    updateUserGoogleId(userId: number, googleId: string | null): Promise<boolean>;

    tryClaimGoogleId(userId: number, googleId: string): Promise<boolean>;

    updateUserAppleId(userId: number, appleId: string | null): Promise<boolean>;

    tryClaimAppleId(userId: number, appleId: string): Promise<boolean>;

    /** Also clears `verification_email_sent_at`. False when no such account exists any more. */
    setEmailVerified(userId: number, verified: boolean): Promise<boolean>;

    /**
     * Starts the purge clock: records that a verification email has just gone
     * out to `sentTo`. Stamps nothing when the account is already verified (a
     * mail crossing with the click must not make it purgeable) or when
     * `sentTo` is no longer its address (the message went somewhere the
     * account cannot verify from). False when nothing was stamped.
     */
    markVerificationEmailSent(userId: number, sentTo: string): Promise<boolean>;

    updatePassword(userId: number, password: string): Promise<boolean>;

    deleteUserById(userId: number): Promise<boolean>;
}
