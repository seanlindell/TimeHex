import { describe, it, expect } from "vitest";
import { eq, sql } from "drizzle-orm";
import { getDb } from "~~/shared/db";
import { settings, users } from "~~/shared/db/schema";
import { expectDatabaseError, query } from "../helpers/database";
import { UserRepository } from "~~/app/utils/server/repositories/UserRepository";
import { createUser } from "../helpers/factories";

/**
 * The eligibility predicate behind the stale-unverified-account sweep, against
 * real SQL.
 *
 * Everything here decides whether an account gets deleted, and none of it is
 * checkable against a mock: a mocked repository returns whatever the test told
 * it to, so it agrees with any predicate at all — including one that has
 * quietly stopped excluding verified accounts. Only PostgreSQL can settle where
 * `verification_email_sent_at <` puts the boundary and whether `IS NULL` on
 * three nullable columns really keeps out the accounts that must survive.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const A_MONTH_AGO = Date.now() - 30 * DAY_MS;

/** Everything the sweep is meant to delete: sent a verification mail long ago, never used, no provider. */
async function createStaleUnverifiedUser(verificationEmailSentAt: number = A_MONTH_AGO): Promise<number> {
	const user = await createUser({ emailVerified: false, verificationEmailSentAt });
	return user.id;
}

/** The ids this scan would purge, out of the ones the caller cares about. */
async function purgeableAmong(
	repository: UserRepository,
	unverifiedBefore: number,
	candidates: number[],
): Promise<number[]> {
	// The database is shared with every other test in the run, so the scan sees
	// accounts this test never created. Narrowing to the candidates keeps the
	// assertions about this test's own rows.
	const ids = await repository.getPurgeableUnverifiedUserIds(unverifiedBefore, 1000);
	return ids.filter((id) => candidates.includes(id));
}

describe("UserRepository.getPurgeableUnverifiedUserIds", () => {
	const repository = new UserRepository();

	it("takes an account mailed before the cutoff and leaves one mailed exactly on it", async () => {
		// `verification_email_sent_at < cutoff`: an account mailed at the very
		// instant the window opens has not yet outlived it. Deleting it would
		// make the window "seven days minus one instant", which is the kind of
		// difference that only shows up in production.
		const sentAt = A_MONTH_AGO;
		const userId = await createStaleUnverifiedUser(sentAt);

		expect(await purgeableAmong(repository, sentAt, [userId])).toEqual([]);
		expect(await purgeableAmong(repository, sentAt + 1, [userId])).toEqual([userId]);
	});

	it("leaves an account mailed after the cutoff alone", async () => {
		const userId = await createStaleUnverifiedUser(Date.now());

		expect(await purgeableAmong(repository, Date.now() - 7 * DAY_MS, [userId])).toEqual([]);
	});

	it("never offers up an unverified account that was never sent a verification email", async () => {
		// The account an instance with no RESEND_API_KEY produces, and the one
		// left behind when a send fails. It can never have verified, so the
		// window has never started and no age makes it eligible.
		const neverMailed = await createUser({ emailVerified: false });

		expect(await purgeableAmong(repository, Date.now(), [neverMailed.id])).toEqual([]);
	});

	it("never offers up a verified account, however old", async () => {
		const verified = await createUser({ emailVerified: true });

		expect(await purgeableAmong(repository, Date.now(), [verified.id])).toEqual([]);
	});

	it("never offers up an account with a Google or Apple identity", async () => {
		// An Apple private-relay signup may legitimately never verify its email,
		// so an OAuth identity is an exemption on its own — these accounts are
		// unverified and older than any window, and must still survive.
		const google = await createUser({
			emailVerified: false,
			verificationEmailSentAt: A_MONTH_AGO,
			googleId: `g-${Date.now()}`,
		});
		const apple = await createUser({
			emailVerified: false,
			verificationEmailSentAt: A_MONTH_AGO,
			appleId: `a-${Date.now()}`,
		});

		expect(await purgeableAmong(repository, Date.now(), [google.id, apple.id])).toEqual([]);
	});

	it("returns the longest-waiting accounts first, and no more than the limit", async () => {
		// Longest-waiting first is what makes a capped batch drain a backlog
		// instead of returning the same accounts every sweep.
		const oldest = await createStaleUnverifiedUser(A_MONTH_AGO - 3000);
		const middle = await createStaleUnverifiedUser(A_MONTH_AGO - 2000);
		const newest = await createStaleUnverifiedUser(A_MONTH_AGO - 1000);

		const ordered = await purgeableAmong(repository, Date.now(), [oldest, middle, newest]);
		expect(ordered).toEqual([oldest, middle, newest]);

		const capped = await repository.getPurgeableUnverifiedUserIds(A_MONTH_AGO, 1);
		expect(capped).toHaveLength(1);
	});
});

describe("UserRepository.lockPurgeableUnverifiedUser", () => {
	const repository = new UserRepository();

	it("confirms an account that still matches the predicate", async () => {
		const userId = await createStaleUnverifiedUser();

		expect(await repository.lockPurgeableUnverifiedUser(userId, Date.now())).toBe(true);
	});

	it("refuses an account that has since verified", async () => {
		const userId = await createStaleUnverifiedUser();
		await repository.setEmailVerified(userId, true);

		expect(await repository.lockPurgeableUnverifiedUser(userId, Date.now())).toBe(false);
	});

	it("refuses an account that has since linked a provider", async () => {
		const userId = await createStaleUnverifiedUser();
		await repository.updateUserGoogleId(userId, `g-linked-${userId}`);

		expect(await repository.lockPurgeableUnverifiedUser(userId, Date.now())).toBe(false);
	});

	it("refuses an account that no longer exists", async () => {
		const userId = await createStaleUnverifiedUser();
		// The signup settings row references the user, so it goes first.
		await getDb().delete(settings).where(eq(settings.user_id, userId));
		await repository.deleteUserById(userId);

		expect(await repository.lockPurgeableUnverifiedUser(userId, Date.now())).toBe(false);
	});
});

describe("UserRepository.setEmailVerified", () => {
	const repository = new UserRepository();

	it("reports whether an account was actually updated", async () => {
		// A verification click can land after the sweep took the account; the
		// caller must not tell the user "verified" when nothing was.
		const userId = await createStaleUnverifiedUser();
		expect(await repository.setEmailVerified(userId, true)).toBe(true);

		await getDb().delete(settings).where(eq(settings.user_id, userId));
		await repository.deleteUserById(userId);
		expect(await repository.setEmailVerified(userId, true)).toBe(false);
	});
});

describe("users.verification_email_sent_at", () => {
	const repository = new UserRepository();

	/** What the row actually holds, read straight out of the table. */
	async function stampFor(userId: number): Promise<number | null> {
		const [row] = await query<{ verification_email_sent_at: string | null }>(
			sql`SELECT verification_email_sent_at FROM users WHERE id = ${userId}`,
		);

		return row?.verification_email_sent_at == null ? null : Number(row.verification_email_sent_at);
	}

	it("starts null and is stamped when a verification email goes out", async () => {
		const user = await createUser({ emailVerified: false });
		expect(await stampFor(user.id)).toBeNull();

		expect(await repository.markVerificationEmailSent(user.id, user.email)).toBe(true);
		expect(await stampFor(user.id)).toBeGreaterThan(Date.now() - 60_000);
	});

	it("refuses to stamp an account that is already verified", async () => {
		// A mail crossing with the click must not make a verified account
		// purgeable — and the check constraint would reject the row anyway.
		const verified = await createUser({ emailVerified: true });

		expect(await repository.markVerificationEmailSent(verified.id, verified.email)).toBe(false);
		expect(await stampFor(verified.id)).toBeNull();
	});

	it("refuses to stamp an account whose address is no longer the one mailed", async () => {
		// A stale session, or an address change that landed while the send was
		// in flight, mails somewhere the account cannot verify from. Starting
		// the clock on that would count a message the user never got.
		const user = await createUser({ emailVerified: false });

		expect(await repository.markVerificationEmailSent(user.id, `old-${user.id}@integration.test`)).toBe(false);
		expect(await stampFor(user.id)).toBeNull();
	});

	it("is cleared on verifying, and stays clear on losing verification", async () => {
		const userId = await createStaleUnverifiedUser();

		await repository.setEmailVerified(userId, true);
		expect(await stampFor(userId)).toBeNull();

		// Un-verifying does not restart the clock: a new mail has to be sent
		// first, or the account would be counted against a message it was
		// never given.
		await repository.setEmailVerified(userId, false);
		expect(await stampFor(userId)).toBeNull();
	});

	it("keeps the stamp when only the username changes", async () => {
		// Otherwise an unverified user renaming themselves once a week would
		// restart the purge window every time and never be swept.
		const userId = await createStaleUnverifiedUser();
		const user = await getDb().select().from(users).where(eq(users.id, userId));

		await repository.updateUserProfile(userId, {
			username: "renamed",
			email: user[0]!.email,
			email_verified: false,
		});

		expect(await stampFor(userId)).toBe(A_MONTH_AGO);
	});

	it("clears the stamp when the email changes", async () => {
		// The old mail went to a different address, so it cannot be held
		// against the new one. The account waits for a fresh verification
		// email rather than inheriting a window it is already past.
		const userId = await createStaleUnverifiedUser();

		await repository.updateUserProfile(userId, {
			username: "corrected",
			email: `corrected-${userId}@integration.test`,
			email_verified: false,
		});

		expect(await stampFor(userId)).toBeNull();
	});

	it("is cleared by linking a provider, and again by unlinking it", async () => {
		// Stamp → link Google → sit linked past the window → unlink. Without
		// the clears, the stamp is still there and aged the moment the
		// exemption goes away, and the next sweep takes an active account
		// that was never given a fresh chance to verify.
		const userId = await createStaleUnverifiedUser();

		await repository.updateUserGoogleId(userId, `g-link-${userId}`);
		expect(await stampFor(userId)).toBeNull();

		// A resend while linked stamps it again (linking does not verify).
		const [row] = await getDb().select().from(users).where(eq(users.id, userId));
		expect(await repository.markVerificationEmailSent(userId, row!.email)).toBe(true);
		expect(await stampFor(userId)).not.toBeNull();

		await repository.updateUserGoogleId(userId, null);
		expect(await stampFor(userId)).toBeNull();
	});

	it("is cleared by claiming a provider id too", async () => {
		const googleUser = await createStaleUnverifiedUser();
		const appleUser = await createStaleUnverifiedUser();

		expect(await repository.tryClaimGoogleId(googleUser, `g-claim-${googleUser}`)).toBe(true);
		expect(await repository.tryClaimAppleId(appleUser, `a-claim-${appleUser}`)).toBe(true);

		expect(await stampFor(googleUser)).toBeNull();
		expect(await stampFor(appleUser)).toBeNull();
	});

	it("refuses a verified row that still carries a stamp", async () => {
		const error = await expectDatabaseError(async () =>
			getDb()
				.insert(users)
				.values({
					username: "inconsistent",
					email: `inconsistent-${Date.now()}@integration.test`,
					email_verified: true,
					verification_email_sent_at: Date.now(),
				}),
		);

		expect(error.code).toBe("23514");
		expect(error.constraint).toBe("users_no_verification_email_when_verified");
	});
});
