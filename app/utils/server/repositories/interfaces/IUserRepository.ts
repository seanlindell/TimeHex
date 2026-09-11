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
}
