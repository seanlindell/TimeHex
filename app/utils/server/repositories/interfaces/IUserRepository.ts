import type { User } from "~~/shared/types/repository/User";

export interface IUserRepository {

    getUserById(userId: number): Promise<User | null>;

    getUserByEmail(email: string): Promise<User | null>;

    getUsersByEmailOrGoogleId(email: string, googleId: string): Promise<User[]>;

    getOtherUserByEmail(email: string, excludeUserId: number): Promise<User[]>;

    updateUserProfile(
        userId: number,
        fields: Pick<User, "username" | "email" | "email_verified">,
    ): Promise<boolean>;

    updateUserGoogleId(userId: number, googleId: string | null): Promise<boolean>;

    setEmailVerified(userId: number, verified: boolean): Promise<boolean>;

    updatePassword(userId: number, password: string): Promise<boolean>;
}
