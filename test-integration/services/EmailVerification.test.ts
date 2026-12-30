import { afterEach, describe, expect, it, vi } from "vitest";
import { hashOneTimeToken } from "~~/app/utils/server/repositories/oneTimeToken";
import { eq, sql } from "drizzle-orm";
import { getDb } from "~~/shared/db";
import { users } from "~~/shared/db/schema";
import { countRows, query, waitForBlockedStatement } from "../helpers/database";
import { resolve } from "../helpers/container";
import type { AccountDeletionOutcome } from "~~/app/utils/server/services/interfaces/IUserService";
import { createUser, type TestUser } from "../helpers/factories";
import { ACCOUNT_CHANGED_WHILE_SAVING } from "~~/app/utils/server/services/SettingsService";

/**
 * An email verification link attests to the address it was sent to (D18 in
 * the hackathon integrity review). The old code read the account, compared
 * its email with the token's `sent_to`, and then set `email_verified` by id
 * alone, so an email change landing between the two left an address nobody
 * had proved verified. The check and the write are now one conditional
 * UPDATE, and an email change deletes the links still in flight.
 */

function deferred() {
	let release!: () => void;
	const promise = new Promise<void>((resolvePromise) => {
		release = resolvePromise;
	});
	return { promise, release };
}

async function issueToken(user: TestUser, sentTo = user.email): Promise<string> {
	const token = `verify-${user.id}-${Math.random().toString(16).slice(2)}`;
	await query(sql`
		INSERT INTO email_verification_tokens (user_id, sent_to, token, expires_at)
		VALUES (${user.id}, ${sentTo}, ${hashOneTimeToken(token)}, ${Math.floor(Date.now() / 1000) + 3600})
	`);
	return token;
}

async function storedUser(id: number) {
	const [row] = await getDb().select().from(users).where(eq(users.id, id));
	return row!;
}

/** A settings save, proving the password the account has now (or none, when it has none). */
async function changeEmail(user: TestUser, email: string) {
	const { password } = await storedUser(user.id);
	return resolve("settingsService").updateUserSettings(
		{ id: user.id, username: user.username, email: user.email, emailVerified: false },
		{ username: user.username, email, timeZoneId: user.timezoneId, entryFillType: "end_time" },
		{ VerifiedPasswordHash: password, BrowserSignedInAt: null },
		// The immediate change of an instance without email, which is what
		// these tests pin; the held change has its own suite
		// (EmailChangeConfirmation.test.ts).
		{ HoldEmailChange: false },
	);
}

/** Make the next call of `method` pause after it has read, until `proceed` is released. */
function pauseAfter<T extends object, K extends keyof T>(target: T, method: K) {
	const original = (target[method] as (...args: unknown[]) => Promise<unknown>).bind(target);
	const read = deferred();
	const proceed = deferred();
	vi.spyOn(target, method as never).mockImplementationOnce((async (...args: unknown[]) => {
		const value = await original(...args);
		read.release();
		await proceed.promise;
		return value;
	}) as never);
	return { read, proceed };
}

describe("email verification is bound to the address it was sent to", () => {
	afterEach(() => vi.restoreAllMocks());

	it("verifies the account when its email is still the address the link went to, and recognizes a second open (ACC-10)", async () => {
		const user = await createUser({ emailVerified: false });
		const token = await issueToken(user);

		expect(await resolve("emailService").completeVerification(token)).toEqual({ Success: true, Message: "Email verified" });

		expect((await storedUser(user.id)).email_verified).toBe(true);
		// Kept with `used_at` set until expiry so reopening the same link does not claim it was copied wrong.
		const [row] = await query<{ used_at: string | null }>(
			sql`SELECT used_at FROM email_verification_tokens WHERE token = ${hashOneTimeToken(token)}`,
		);
		expect(row?.used_at).not.toBeNull();

		expect(await resolve("emailService").completeVerification(token)).toEqual({
			Success: true,
			Message: "This email is already verified",
		});
	});

	it("handles two concurrent opens of the same verification link cleanly (ACC-10)", async () => {
		const user = await createUser({ emailVerified: false });
		const token = await issueToken(user);

		const results = await Promise.all([
			resolve("emailService").completeVerification(token),
			resolve("emailService").completeVerification(token),
		]);

		expect(results.every((result) => result.Success)).toBe(true);
		expect(results.map((result) => result.Message).sort()).toEqual([
			"Email verified",
			"This email is already verified",
		]);
		expect((await storedUser(user.id)).email_verified).toBe(true);
	});

	it("honors a verification link after a settings save trims the same email address", async () => {
		const user = await createUser({ emailVerified: false });
		const legacyEmail = ` ${user.email} `;
		await getDb().update(users).set({ email: legacyEmail }).where(eq(users.id, user.id));
		const token = await issueToken(user, legacyEmail);

		expect((await changeEmail(user, user.email)).Success).toBe(true);
		expect((await storedUser(user.id)).email).toBe(user.email);

		expect(await resolve("emailService").completeVerification(token)).toMatchObject({ Success: true });
		expect((await storedUser(user.id)).email_verified).toBe(true);
	});

	// The token still exists here, so only the conditional UPDATE's email
	// predicate stands between it and verifying an address nobody proved.
	it("refuses a link that is still valid but was sent to an address the account no longer has", async () => {
		const user = await createUser({ emailVerified: false });
		const token = await issueToken(user, `previous_${user.email}`);

		const result = await resolve("emailService").completeVerification(token);

		expect(result.Success).toBe(false);
		const stored = await storedUser(user.id);
		expect(stored.email).toBe(user.email);
		expect(stored.email_verified).toBe(false);
	});

	it("refuses a link for the old address when the email changes after the link was read (D18)", async () => {
		const user = await createUser({ emailVerified: false });
		const token = await issueToken(user);

		// Pause the verification right after it has read the token, change the
		// email in between, then let it finish.
		const tokenRepository = resolve("emailVerificationTokenRepository");
		const original = tokenRepository.getTokenByToken.bind(tokenRepository);
		const read = deferred();
		const proceed = deferred();
		vi.spyOn(tokenRepository, "getTokenByToken").mockImplementationOnce(async (value) => {
			const row = await original(value);
			read.release();
			await proceed.promise;
			return row;
		});

		const verifying = resolve("emailService").completeVerification(token);
		const newEmail = `uncontrolled_${user.email}`;
		try {
			await read.promise;
			expect((await changeEmail(user, newEmail)).Success).toBe(true);
		} finally {
			proceed.release();
		}

		expect((await verifying).Success).toBe(false);
		const stored = await storedUser(user.id);
		expect(stored.email).toBe(newEmail);
		expect(stored.email_verified).toBe(false);
	});

	it("deletes the links in flight when the email changes, so changing it back does not revive them", async () => {
		const user = await createUser({ emailVerified: false });
		const token = await issueToken(user);

		expect((await changeEmail(user, `other_${user.email}`)).Success).toBe(true);
		expect((await changeEmail(user, user.email)).Success).toBe(true);

		const result = await resolve("emailService").completeVerification(token);

		expect(result.Success).toBe(false);
		expect((await storedUser(user.id)).email_verified).toBe(false);
	});

	it("refuses a link read before the email changed away and back", async () => {
		const user = await createUser({ emailVerified: false });
		const token = await issueToken(user);
		const { read, proceed } = pauseAfter(resolve("emailVerificationTokenRepository"), "getTokenByToken");

		const verifying = resolve("emailService").completeVerification(token);
		try {
			await read.promise;
			// The first change deletes the link; the second puts the address back.
			expect((await changeEmail(user, `other_${user.email}`)).Success).toBe(true);
			expect((await changeEmail(user, user.email)).Success).toBe(true);
		} finally {
			proceed.release();
		}

		expect((await verifying).Success).toBe(false);
		expect((await storedUser(user.id)).email_verified).toBe(false);
	});

	// Verification takes the token row, then the user row; account deletion
	// and an email change take them in the same order, so overlapping them
	// waits rather than deadlocks.
	it("lets account deletion overlap a verification without a deadlock", async () => {
		const user = await createUser({ emailVerified: false });
		const token = await issueToken(user);
		const userRepository = resolve("userRepository");
		const verify = userRepository.verifyEmailIfCurrent.bind(userRepository);
		const reached = deferred();
		const proceed = deferred();
		// Hold the verification between its two writes, with the token row taken.
		vi.spyOn(userRepository, "verifyEmailIfCurrent").mockImplementationOnce(async (...args) => {
			reached.release();
			await proceed.promise;
			return verify(...args);
		});

		const verifying = resolve("emailService").completeVerification(token);
		let deleting: Promise<AccountDeletionOutcome> | undefined;
		try {
			await reached.promise;
			// Started from the test, outside the verification's transaction, so
			// it runs on its own connection; wait until it is actually blocked on
			// the token row before letting the verification take the user row.
			deleting = resolve("userService").deleteAccount(user.id);
			await waitForBlockedStatement("email_verification_tokens");
		} finally {
			proceed.release();
			await Promise.allSettled([verifying, deleting]);
		}

		expect((await verifying).Success).toBe(true);
		expect(await deleting!).toEqual({ AppleAccessRemains: false });
		expect(await countRows(sql`SELECT COUNT(*) AS count FROM users WHERE id = ${user.id}`)).toBe(0);
	});

	it("keeps the links when a save leaves the email alone", async () => {
		const user = await createUser({ emailVerified: false });
		const token = await issueToken(user);

		expect((await changeEmail(user, user.email)).Success).toBe(true);

		expect((await resolve("emailService").completeVerification(token)).Success).toBe(true);
	});
});

/**
 * A settings save decides from the account it read: whether the email is
 * changing, and whether the password it was given is the account's. The
 * profile write goes through only while the account is still what it read.
 */
/**
 * Lets two writes of one account overlap again. Every scoring write now waits
 * for the account's cache lock, so the interleaving these tests force cannot
 * happen through the services; the checks they cover stay as the guard for a
 * write that does not take that lock.
 */
function skipCacheLock(): void {
	vi.spyOn(resolve("dayRecordRepository"), "lockUserCache").mockResolvedValue();
}

describe("a settings save does not write over what it did not see", () => {
	afterEach(() => vi.restoreAllMocks());

	it("refuses a save that read the old email when an email change lands first", async () => {
		skipCacheLock();
		const user = await createUser({ emailVerified: true });
		const { read, proceed } = pauseAfter(resolve("userRepository"), "getUserById");

		// No email change in this save, so it needs no password...
		const unchanged = changeEmail(user, user.email);
		const moved = `moved_${user.email}`;
		try {
			await read.promise;
			// ...while a change with the password commits in between.
			expect((await changeEmail(user, moved)).Success).toBe(true);
		} finally {
			proceed.release();
		}

		expect(await unchanged).toMatchObject({ Success: false, Message: ACCOUNT_CHANGED_WHILE_SAVING });
		expect((await storedUser(user.id)).email).toBe(moved);
	});

	it("does not restore a verification that an email change away and back cleared meanwhile", async () => {
		skipCacheLock();
		const user = await createUser({ emailVerified: true });
		const { read, proceed } = pauseAfter(resolve("userRepository"), "getUserById");

		// A save that keeps the email reads the account while it is verified...
		const keeping = changeEmail(user, user.email);
		try {
			await read.promise;
			// ...then the address changes away and back, clearing verification.
			expect((await changeEmail(user, `away_${user.email}`)).Success).toBe(true);
			expect((await changeEmail(user, user.email)).Success).toBe(true);
		} finally {
			proceed.release();
		}

		expect(await keeping).toMatchObject({ Success: true, MarkEmailVerified: false });
		expect((await storedUser(user.id)).email_verified).toBe(false);
	});

	it("answers 'in use', not a database error, when another account takes the address after the check", async () => {
		const user = await createUser({ emailVerified: true });
		const other = await createUser();
		const wanted = `wanted_${user.email}`;
		const { read, proceed } = pauseAfter(resolve("userRepository"), "getUserById");

		const changing = changeEmail(user, wanted);
		try {
			await read.promise;
			await getDb().update(users).set({ email: wanted }).where(eq(users.id, other.id));
		} finally {
			proceed.release();
		}

		expect(await changing).toMatchObject({ Success: false, Message: "Email already in use" });
		expect((await storedUser(user.id)).email).toBe(user.email);
	});

	it("saves preferences sent without a username, leaving the user row alone", async () => {
		const user = await createUser({ emailVerified: true });

		const result = await resolve("settingsService").updateUserSettings(
			{ id: user.id, username: user.username, email: user.email, emailVerified: true },
			{ username: undefined as unknown as string, email: user.email, timeZoneId: user.timezoneId, entryFillType: "start_time" },
			{ VerifiedPasswordHash: null, BrowserSignedInAt: null },
		);

		expect(result).toMatchObject({ Success: true, Username: user.username, Email: user.email, MarkEmailVerified: true });
	});

	it("stores a legacy address with surrounding spaces trimmed, without asking for the password", async () => {
		const user = await createUser({ emailVerified: true });
		await getDb().update(users).set({ email: ` ${user.email} ` }).where(eq(users.id, user.id));

		const result = await resolve("settingsService").updateUserSettings(
			{ id: user.id, username: user.username, email: user.email, emailVerified: true },
			{ username: user.username, email: user.email, timeZoneId: user.timezoneId, entryFillType: "end_time" },
			{ VerifiedPasswordHash: null, BrowserSignedInAt: null },
		);

		expect(result).toMatchObject({ Success: true, Email: user.email, MarkEmailVerified: true });
		const stored = await storedUser(user.id);
		expect(stored.email).toBe(user.email);
		expect(stored.email_verified).toBe(true);
	});

	// The previous timezone decides whether a history row is written. Read
	// before the transaction, a revert overlapping the change it reverts saw
	// the old value and recorded nothing, leaving history on the reverted zone.
	it("records a timezone revert that overlaps the change it reverts", async () => {
		skipCacheLock();
		const user = await createUser({ emailVerified: true });
		const original = user.timezoneId;
		const other = (await resolve("timezoneRepository").getTimezoneByName("Europe/London"))!.id;
		const settingsRepository = resolve("settingsRepository");
		const lockedRead = settingsRepository.getSettingsByUserIdForUpdate.bind(settingsRepository);
		const reached = deferred();
		const proceed = deferred();
		vi.spyOn(settingsRepository, "getSettingsByUserIdForUpdate").mockImplementationOnce(async (id) => {
			const row = await lockedRead(id);
			reached.release();
			await proceed.promise;
			return row;
		});
		const saveZone = (timeZoneId: number) =>
			resolve("settingsService").updateUserSettings(
				{ id: user.id, username: user.username, email: user.email, emailVerified: true },
				{ username: user.username, email: user.email, timeZoneId, entryFillType: "end_time" },
				{ VerifiedPasswordHash: null, BrowserSignedInAt: null },
			);
		const before = await countRows(sql`SELECT COUNT(*) AS count FROM user_timezone_history WHERE user_id = ${user.id}`);

		const changing = saveZone(other);
		let reverting: ReturnType<typeof saveZone> | undefined;
		try {
			await reached.promise;
			// Started from the test, so it runs on its own connection and has
			// to wait for the first save's row lock.
			reverting = saveZone(original);
			await waitForBlockedStatement("settings");
		} finally {
			// Never leave the first save holding its lock and connection.
			proceed.release();
			await Promise.allSettled([changing, reverting]);
		}

		expect((await changing).Success).toBe(true);
		expect((await reverting!).Success).toBe(true);
		const history = await query<{ timezone_id: number }>(
			sql`SELECT timezone_id FROM user_timezone_history WHERE user_id = ${user.id} ORDER BY id`,
		);
		// The factory's account has no history, so the first change also records
		// the zone it started in (#252).
		expect(history.slice(before).map((row) => Number(row.timezone_id))).toEqual([original, other, original]);
		// And the lookup the reports use agrees, even when both rows carry the
		// same second.
		const [{ name: originalName }] = await query<{ name: string }>(sql`SELECT name FROM time_zones WHERE id = ${original}`) as [{ name: string }];
		expect((await resolve("timezoneService").getTimeline(user.id)).zoneAt(Math.floor(Date.now() / 1000) + 60))
			.toBe(originalName);
	});

	it("takes the later of two timezone changes saved in the same second", async () => {
		const user = await createUser({ emailVerified: true });
		const london = (await resolve("timezoneRepository").getTimezoneByName("Europe/London"))!;
		const tokyo = (await resolve("timezoneRepository").getTimezoneByName("Asia/Tokyo"))!;
		const second = 1_800_000_000;
		await query(sql`INSERT INTO user_timezone_history (user_id, timezone_id, changed_at, changed_by)
			VALUES (${user.id}, ${tokyo.id}, ${second}, 'test'), (${user.id}, ${london.id}, ${second}, 'test')`);
		expect((await resolve("timezoneService").getTimeline(user.id)).zoneAt(second + 1)).toBe("Europe/London");

		// The same, the other way round, so the answer cannot come from row order.
		await query(sql`INSERT INTO user_timezone_history (user_id, timezone_id, changed_at, changed_by)
			VALUES (${user.id}, ${london.id}, ${second + 10}, 'test'), (${user.id}, ${tokyo.id}, ${second + 10}, 'test')`);
		expect((await resolve("timezoneService").getTimeline(user.id)).zoneAt(second + 11)).toBe("Asia/Tokyo");
	});

	it("refuses an email change whose password was reset after it was checked", async () => {
		const user = await createUser({ emailVerified: true, password: "hash-before-reset" });
		const { read, proceed } = pauseAfter(resolve("userRepository"), "getUserById");

		const changing = changeEmail(user, `taken_${user.email}`);
		try {
			await read.promise;
			await getDb().update(users).set({ password: "hash-after-reset" }).where(eq(users.id, user.id));
		} finally {
			proceed.release();
		}

		expect(await changing).toMatchObject({ Success: false, Message: ACCOUNT_CHANGED_WHILE_SAVING });
		expect((await storedUser(user.id)).email).toBe(user.email);
	});

	// The save runs inside the account's cache-lock transaction, which its own
	// run() joins: the refusal has to undo the writes made before it, not
	// commit them along with an answer that says nothing was saved.
	it("leaves the settings and the verification links as they were when it refuses", async () => {
		const user = await createUser({ emailVerified: false, password: "hash-before-reset" });
		await issueToken(user);
		const settingsBefore = await query<{ entry_fill_type: string }>(sql`SELECT entry_fill_type FROM settings WHERE user_id = ${user.id}`);
		const { read, proceed } = pauseAfter(resolve("userRepository"), "getUserById");

		const saving = resolve("settingsService").updateUserSettings(
			{ id: user.id, username: user.username, email: user.email, emailVerified: false },
			{ username: user.username, email: `moved_${user.email}`, timeZoneId: user.timezoneId, entryFillType: "split_time" },
			{ VerifiedPasswordHash: "hash-before-reset", BrowserSignedInAt: null },
		);
		try {
			await read.promise;
			await getDb().update(users).set({ password: "hash-after-reset" }).where(eq(users.id, user.id));
		} finally {
			proceed.release();
		}

		expect(await saving).toMatchObject({ Success: false, Message: ACCOUNT_CHANGED_WHILE_SAVING });
		expect(await query<{ entry_fill_type: string }>(sql`SELECT entry_fill_type FROM settings WHERE user_id = ${user.id}`)).toEqual(settingsBefore);
		expect(settingsBefore[0]!.entry_fill_type).not.toBe("split_time");
		expect(await countRows(sql`SELECT COUNT(*) AS count FROM email_verification_tokens WHERE user_id = ${user.id}`)).toBe(1);
	});
});
