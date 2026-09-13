import { eq, and, or, not, isNull, isNotNull, lt, asc, sql } from "drizzle-orm";
import { getDb } from "~~/shared/db";
import { users } from "~~/shared/db/schema";
import {
    UserIdentityConflictError,
    type IUserRepository,
    type CreateUserInput,
} from "./interfaces/IUserRepository";
import type { User } from "~~/shared/types/repository/User";
import { isUniqueViolation } from "./isUniqueViolation";

/**
 * The advisory-lock key for the first-account gate. Distinct from the one
 * `shared/db/migrate.ts` holds during boot, which is session-level on its own
 * connection and never contends with this one.
 */
const FIRST_ACCOUNT_LOCK_ID = 827364502;

export class UserRepository implements IUserRepository {

    async createUser(user: CreateUserInput): Promise<number> {
        try {
            const inserted = await getDb()
                .insert(users)
                .values(user)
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

    /**
     * The one predicate that decides whether an account may be purged. Both the
     * scan and the re-check under lock build their WHERE clause from it, so the
     * two cannot drift apart and start disagreeing about who is eligible.
     */
    private purgeableUnverified(sentBefore: number) {
        return and(
            eq(users.email_verified, false),
            isNotNull(users.verification_email_sent_at),
            isNull(users.google_id),
            isNull(users.apple_id),
            lt(users.verification_email_sent_at, sentBefore),
        );
    }

    async getPurgeableUnverifiedUserIds(sentBefore: number, limit: number): Promise<number[]> {
        const rows = await getDb()
            .select({ id: users.id })
            .from(users)
            .where(this.purgeableUnverified(sentBefore))
            .orderBy(asc(users.verification_email_sent_at))
            .limit(limit);

        return rows.map((row) => row.id);
    }

    async lockPurgeableUnverifiedUser(userId: number, sentBefore: number): Promise<boolean> {
        const rows = await getDb()
            .select({ id: users.id })
            .from(users)
            .where(and(eq(users.id, userId), this.purgeableUnverified(sentBefore)))
            .for("update");

        return rows.length > 0;
    }

    async updateUserProfile(
        userId: number,
        fields: Pick<User, "username" | "email" | "email_verified">,
    ): Promise<boolean> {
        await getDb()
            .update(users)
            .set({
                ...fields,
                // Keep the clock only while the outstanding verification email
                // still applies. A verified account has none, and an address
                // change makes the last mail irrelevant — it went somewhere
                // else — so the account waits for a new one rather than
                // inheriting a window it never had a chance to use. The
                // comparison sees the pre-update email, which is the point.
                verification_email_sent_at: fields.email_verified
                    ? null
                    : sql`CASE WHEN ${users.email} = ${fields.email} THEN ${users.verification_email_sent_at} ELSE NULL END`,
            })
            .where(eq(users.id, userId));

        return true;
    }

    /**
     * Every provider link or unlink also clears the purge clock. A linked
     * account is exempt from the sweep, so a stamp it carries is meaningless —
     * and dangerous, because it would still be there, aged, the day the last
     * provider is unlinked and the exemption goes away. Clearing on unlink as
     * well covers a mail sent *while* linked: either way the account has to be
     * sent a fresh verification email before the clock can start.
     */
    private providerChange<T extends { google_id: string | null } | { apple_id: string | null }>(fields: T) {
        return { ...fields, verification_email_sent_at: null };
    }

    async updateUserGoogleId(userId: number, googleId: string | null): Promise<boolean> {
        const updated = await getDb()
            .update(users)
            .set(this.providerChange({ google_id: googleId }))
            .where(eq(users.id, userId))
            .returning({ id: users.id });

        return updated.length > 0;
    }

    async tryClaimGoogleId(userId: number, googleId: string): Promise<boolean> {
        try {
            const updated = await getDb()
                .update(users)
                .set(this.providerChange({ google_id: googleId }))
                .where(and(eq(users.id, userId), isNull(users.google_id)))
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

    async updateUserAppleId(userId: number, appleId: string | null): Promise<boolean> {
        const updated = await getDb()
            .update(users)
            .set(this.providerChange({ apple_id: appleId }))
            .where(eq(users.id, userId))
            .returning({ id: users.id });

        return updated.length > 0;
    }

    async tryClaimAppleId(userId: number, appleId: string): Promise<boolean> {
        try {
            const updated = await getDb()
                .update(users)
                .set(this.providerChange({ apple_id: appleId }))
                .where(and(eq(users.id, userId), isNull(users.apple_id)))
                .returning({ id: users.id });

            return updated.length > 0;
        } catch (error) {
            if (isUniqueViolation(error)) {
                return false;
            }

            throw error;
        }
    }

    async setEmailVerified(userId: number, verified: boolean): Promise<boolean> {
        const updated = await getDb()
            .update(users)
            // Verified or not, nothing is outstanding after this: verifying
            // consumes the mail, and un-verifying means a new one has to be
            // sent before the purge clock may start again.
            .set({ email_verified: verified, verification_email_sent_at: null })
            .where(eq(users.id, userId))
            .returning({ id: users.id });

        // Zero rows means the account is gone — the sweep can take one whose
        // verification click arrives after its window closed. Saying so lets
        // the caller report that rather than "verified".
        return updated.length > 0;
    }

    async markVerificationEmailSent(userId: number, sentTo: string): Promise<boolean> {
        const updated = await getDb()
            .update(users)
            .set({ verification_email_sent_at: Date.now() })
            // The address has to still be the account's: a stale session, or a
            // change that landed while the send was in flight, mails an
            // address the account no longer has, and a clock started by that
            // message would count against one the user was never sent.
            .where(and(eq(users.id, userId), eq(users.email, sentTo), eq(users.email_verified, false)))
            .returning({ id: users.id });

        return updated.length > 0;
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
