import { eq, and, or, not } from "drizzle-orm";
import { getDb } from "~~/shared/db";
import { users } from "~~/shared/db/schema";
import type { IUserRepository, CreateUserInput } from "./interfaces/IUserRepository";
import type { User } from "~~/shared/types/repository/User";

export class UserRepository implements IUserRepository {

    async createUser(user: CreateUserInput): Promise<number> {
        const inserted = await getDb()
            .insert(users)
            .values(user)
            .returning({ id: users.id });

        return inserted[0]!.id;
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
            .where(eq(users.email, email));

        return result.length > 0 ? result[0]! : null;
    }

    async getUsersByEmailOrGoogleId(email: string, googleId: string): Promise<User[]> {
        return await getDb()
            .select()
            .from(users)
            .where(
                or(
                    eq(users.email, email),
                    eq(users.google_id, googleId),
                ),
            );
    }

    async getUsersByEmailOrAppleId(email: string, appleId: string): Promise<User[]> {
        return await getDb()
            .select()
            .from(users)
            .where(
                or(
                    eq(users.email, email),
                    eq(users.apple_id, appleId),
                ),
            );
    }

    async getUserByAppleId(appleId: string): Promise<User | null> {
        const result = await getDb()
            .select()
            .from(users)
            .where(eq(users.apple_id, appleId));

        return result.length > 0 ? result[0]! : null;
    }

    async getSuspensionByUserId(userId: number): Promise<number | null> {
        const result = await getDb()
            .select({ suspended_until: users.suspended_until })
            .from(users)
            .where(eq(users.id, userId));

        return result.length > 0 ? result[0]!.suspended_until : null;
    }

    async getOtherUserByEmail(email: string, excludeUserId: number): Promise<User[]> {
        return await getDb()
            .select()
            .from(users)
            .where(
                and(
                    eq(users.email, email),
                    not(eq(users.id, excludeUserId)),
                ),
            );
    }

    async updateUserProfile(
        userId: number,
        fields: Pick<User, "username" | "email" | "email_verified">,
    ): Promise<boolean> {
        await getDb()
            .update(users)
            .set(fields)
            .where(eq(users.id, userId));

        return true;
    }

    async updateUserGoogleId(userId: number, googleId: string | null): Promise<boolean> {
        await getDb()
            .update(users)
            .set({ google_id: googleId })
            .where(eq(users.id, userId));

        return true;
    }

    async updateUserAppleId(userId: number, appleId: string | null): Promise<boolean> {
        await getDb()
            .update(users)
            .set({ apple_id: appleId })
            .where(eq(users.id, userId));

        return true;
    }

    async setEmailVerified(userId: number, verified: boolean): Promise<boolean> {
        await getDb()
            .update(users)
            .set({ email_verified: verified })
            .where(eq(users.id, userId));

        return true;
    }

    async updatePassword(userId: number, password: string): Promise<boolean> {
        await getDb()
            .update(users)
            .set({ password: password })
            .where(eq(users.id, userId));

        return true;
    }

    async deleteUserById(userId: number): Promise<boolean> {
        await getDb()
            .delete(users)
            .where(eq(users.id, userId));

        return true;
    }
}
