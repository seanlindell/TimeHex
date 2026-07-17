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

export interface IUserRepository {

    createUser(user: CreateUserInput): Promise<number>;

    getUserById(userId: number): Promise<User | null>;

    getUserByEmail(email: string): Promise<User | null>;

    getUsersByEmailOrGoogleId(email: string, googleId: string): Promise<User[]>;

    getUsersByEmailOrAppleId(email: string, appleId: string): Promise<User[]>;

    getUserByAppleId(appleId: string): Promise<User | null>;

    getOtherUserByEmail(email: string, excludeUserId: number): Promise<User[]>;

    updateUserProfile(
        userId: number,
        fields: Pick<User, "username" | "email" | "email_verified">,
    ): Promise<boolean>;

    updateUserGoogleId(userId: number, googleId: string | null): Promise<boolean>;

    updateUserAppleId(userId: number, appleId: string | null): Promise<boolean>;

    setEmailVerified(userId: number, verified: boolean): Promise<boolean>;

    updatePassword(userId: number, password: string): Promise<boolean>;

    deleteUserById(userId: number): Promise<boolean>;
}
