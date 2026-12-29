import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hashOneTimeToken } from "~~/app/utils/server/repositories/oneTimeToken";
import { eq, sql } from "drizzle-orm";
import { getDb } from "~~/shared/db";
import { accountDeletionTokens, apiKeys, emailVerificationTokens, passwordResetTokens, users } from "~~/shared/db/schema";
import { InvalidAccountDeletionTokenError } from "~~/app/utils/server/services/interfaces/IUserService";
import { CredentialSupersededError } from "~~/app/utils/server/services/interfaces/IApiKeyService";
import { countRows, query } from "../helpers/database";
import { resolve } from "../helpers/container";
import { createApiKey, createUser, type TestUser } from "../helpers/factories";

const { sendMock } = vi.hoisted(() => ({ sendMock: vi.fn() }));
vi.mock("resend", () => ({
	Resend: class {
		emails = { send: sendMock };
	},
}));

/**
 * Password reset links and account-deletion codes against PostgreSQL
 * (hackathon 2026-11-30, findings SEC-2, SEC-9, DAT-2 and DAT-4; the cases
 * are carried over from the explore-security and explore-data branches).
 */

function deferred() {
	let release!: () => void;
	const promise = new Promise<void>((resolvePromise) => {
		release = resolvePromise;
	});
	return { promise, release };
}

/** The token in the last email handed to the provider: a link's `token=` or the deletion code. */
function lastEmailedToken(): string {
	const html = String((sendMock.mock.calls.at(-1)?.[0] as { html?: string } | undefined)?.html ?? "");
	const match = /token=([0-9a-f-]{36})|<strong>([0-9a-f-]{36})<\/strong>/.exec(html);
	if (match == null) throw new Error("no token in the last email");
	return match[1] ?? match[2]!;
}

async function issueResetToken(user: TestUser): Promise<string> {
	const token = `reset-${user.id}-${Math.random().toString(16).slice(2)}`;
	await query(sql`
		INSERT INTO password_reset_tokens (user_id, token, expires_at)
		VALUES (${user.id}, ${hashOneTimeToken(token)}, ${Math.floor(Date.now() / 1000) + 3600})
	`);
	return token;
}

async function storedPassword(id: number): Promise<string | null> {
	const [row] = await getDb().select({ password: users.password }).from(users).where(eq(users.id, id));
	return row!.password;
}

async function saveSettings(user: TestUser, email: string) {
	return resolve("settingsService").updateUserSettings(
		{ id: user.id, username: user.username, email: user.email, emailVerified: true },
		{ username: user.username, email, timeZoneId: user.timezoneId, entryFillType: "end_time" },
		{ VerifiedPasswordHash: await storedPassword(user.id), BrowserSignedInAt: null },
		// The immediate change of an instance without email, whose token
		// handling these tests pin; the held change has its own suite
		// (EmailChangeConfirmation.test.ts).
		{ HoldEmailChange: false },
	);
}

beforeEach(() => {
	sendMock.mockReset();
	sendMock.mockResolvedValue({ error: null });
});

afterEach(() => {
	vi.unstubAllEnvs();
	vi.restoreAllMocks();
});

describe("password reset links (SEC-2, DAT-4)", () => {
	it("completing a password reset voids every other reset link the account was sent", async () => {
		const user = await createUser();
		const first = await issueResetToken(user);
		const second = await issueResetToken(user);

		const service = resolve("passwordResetService");
		expect((await service.completePasswordReset(first, "hash-after-first-reset")).Success).toBe(true);

		// The owner has just chosen a new password. A second link still
		// sitting in the mailbox (or with whoever read it) must not replace it.
		const replay = await service.completePasswordReset(second, "hash-from-older-link");
		expect(replay.Success).toBe(false);
		expect(await storedPassword(user.id)).toBe("hash-after-first-reset");
		expect(await countRows(sql`SELECT COUNT(*) AS count FROM password_reset_tokens WHERE user_id = ${user.id}`)).toBe(0);
	});

	it("leaves another account's reset links alone", async () => {
		const user = await createUser();
		const other = await createUser();
		const mine = await issueResetToken(user);
		const theirs = await issueResetToken(other);

		expect((await resolve("passwordResetService").completePasswordReset(mine, "new-hash")).Success).toBe(true);

		expect(await countRows(sql`SELECT COUNT(*) AS count FROM password_reset_tokens WHERE token = ${hashOneTimeToken(theirs)}`)).toBe(1);
	});

	it("one reset link resets the password only once, when the second submission finishes first", async () => {
		const user = await createUser();
		const token = await issueResetToken(user);

		const repository = resolve("passwordResetTokenRepository");
		const original = repository.getTokenByToken.bind(repository);
		const firstHasRead = deferred();
		const secondIsDone = deferred();
		// The first submission reads the token, then waits until the second
		// has finished, so the two interleave the same way on every run.
		vi.spyOn(repository, "getTokenByToken").mockImplementationOnce(async (value: string) => {
			const row = await original(value);
			firstHasRead.release();
			await secondIsDone.promise;
			return row;
		});

		const service = resolve("passwordResetService");
		const first = service.completePasswordReset(token, "hash-from-first-submission");
		await firstHasRead.promise;
		const second = await service.completePasswordReset(token, "hash-from-second-submission");
		secondIsDone.release();
		const results = [await first, second];

		expect(results.filter((result) => result.Success)).toHaveLength(1);
		expect(await storedPassword(user.id)).toBe("hash-from-second-submission");
	});

	it("one reset link resets the password only once, when both submissions read it before either writes", async () => {
		const user = await createUser({ emailVerified: true, password: "original-hash" });
		const token = await issueResetToken(user);

		const repository = resolve("passwordResetTokenRepository");
		const original = repository.getTokenByToken.bind(repository);
		let seen = 0;
		const bothRead = deferred();
		vi.spyOn(repository, "getTokenByToken").mockImplementation(async (value) => {
			const row = await original(value);
			seen++;
			if (seen === 2) bothRead.release();
			await bothRead.promise;
			return row;
		});

		const service = resolve("passwordResetService");
		const [first, second] = await Promise.all([
			service.completePasswordReset(token, "password-one"),
			service.completePasswordReset(token, "password-two"),
		]);

		const winners = [first, second].filter((result) => result.Success);
		expect(winners).toHaveLength(1);
		expect(await storedPassword(user.id)).toBe(first.Success ? "password-one" : "password-two");
	});

	it("serializes two concurrent submissions using two different reset links for the same account without deadlocking", async () => {
		const user = await createUser({ emailVerified: true, password: "original-hash" });
		const firstToken = await issueResetToken(user);
		const secondToken = await issueResetToken(user);

		const repository = resolve("passwordResetTokenRepository");
		const original = repository.getTokenByToken.bind(repository);
		let seen = 0;
		const bothRead = deferred();
		vi.spyOn(repository, "getTokenByToken").mockImplementation(async (value) => {
			const row = await original(value);
			seen++;
			if (seen === 2) bothRead.release();
			await bothRead.promise;
			return row;
		});

		const service = resolve("passwordResetService");
		const [first, second] = await Promise.all([
			service.completePasswordReset(firstToken, "password-from-first-link"),
			service.completePasswordReset(secondToken, "password-from-second-link"),
		]);

		const winners = [first, second].filter((result) => result.Success);
		expect(winners).toHaveLength(1);
		expect(await storedPassword(user.id)).toBe(first.Success ? "password-from-first-link" : "password-from-second-link");
		expect(await countRows(sql`SELECT COUNT(*) AS count FROM password_reset_tokens WHERE user_id = ${user.id}`)).toBe(0);
	});
});

describe("email change and links already in flight (SEC-9, DAT-2)", () => {
	it("an email change voids the password reset links sent to the old address", async () => {
		const user = await createUser();
		const token = await issueResetToken(user);
		const password = await storedPassword(user.id);

		expect((await saveSettings(user, `moved-${user.email}`)).Success).toBe(true);

		const result = await resolve("passwordResetService").completePasswordReset(token, "hash-via-old-mailbox");
		expect(result.Success).toBe(false);
		expect(await storedPassword(user.id)).toBe(password);
	});

	it("an email change voids a pending account-deletion code", async () => {
		const user = await createUser({ emailVerified: true });
		const deleteToken = `delete-${user.id}-${Math.random().toString(16).slice(2)}`;
		await getDb().insert(accountDeletionTokens).values({
			user_id: user.id,
			token: hashOneTimeToken(deleteToken),
			expires_at: Math.floor(Date.now() / 1000) + 3600,
		});

		expect((await saveSettings(user, `new_${user.email}`)).Success).toBe(true);

		expect((await resolve("emailService").verifyAccountDeletionToken(user.id, deleteToken)).Success).toBe(false);
	});

	it("a save that keeps the address keeps the links in flight", async () => {
		const user = await createUser({ emailVerified: true });
		const resetToken = await issueResetToken(user);
		const deleteToken = `delete-${user.id}-${Math.random().toString(16).slice(2)}`;
		await getDb().insert(accountDeletionTokens).values({
			user_id: user.id,
			token: hashOneTimeToken(deleteToken),
			expires_at: Math.floor(Date.now() / 1000) + 3600,
		});

		// Padded, as a client might send it: the same address once trimmed.
		expect((await saveSettings(user, ` ${user.email} `)).Success).toBe(true);

		expect(await countRows(sql`SELECT COUNT(*) AS count FROM ${passwordResetTokens} WHERE token = ${hashOneTimeToken(resetToken)}`)).toBe(1);
		expect((await resolve("emailService").verifyAccountDeletionToken(user.id, deleteToken)).Success).toBe(true);
	});
});

describe("undelivered token cleanup against PostgreSQL (DAT-16)", () => {
	it("deleteByToken removes only the specified token row on all three token tables", async () => {
		const user = await createUser({ emailVerified: true });
		const expiresAt = Math.floor(Date.now() / 1000) + 3600;

		const verifyKeep = `verify-keep-${user.id}`;
		const verifyDrop = `verify-drop-${user.id}`;
		await getDb().insert(emailVerificationTokens).values([
			{ user_id: user.id, sent_to: user.email, token: hashOneTimeToken(verifyKeep), expires_at: expiresAt },
			{ user_id: user.id, sent_to: user.email, token: hashOneTimeToken(verifyDrop), expires_at: expiresAt },
		]);
		await resolve("emailVerificationTokenRepository").deleteByToken(verifyDrop);
		expect(await countRows(sql`SELECT COUNT(*) AS count FROM ${emailVerificationTokens} WHERE token = ${hashOneTimeToken(verifyDrop)}`)).toBe(0);
		expect(await countRows(sql`SELECT COUNT(*) AS count FROM ${emailVerificationTokens} WHERE token = ${hashOneTimeToken(verifyKeep)}`)).toBe(1);

		const resetKeep = await issueResetToken(user);
		const resetDrop = await issueResetToken(user);
		await resolve("passwordResetTokenRepository").deleteByToken(resetDrop);
		expect(await countRows(sql`SELECT COUNT(*) AS count FROM ${passwordResetTokens} WHERE token = ${hashOneTimeToken(resetDrop)}`)).toBe(0);
		expect(await countRows(sql`SELECT COUNT(*) AS count FROM ${passwordResetTokens} WHERE token = ${hashOneTimeToken(resetKeep)}`)).toBe(1);

		const delKeep = `del-keep-${user.id}`;
		const delDrop = `del-drop-${user.id}`;
		await getDb().insert(accountDeletionTokens).values([
			{ user_id: user.id, token: hashOneTimeToken(delKeep), expires_at: expiresAt },
			{ user_id: user.id, token: hashOneTimeToken(delDrop), expires_at: expiresAt },
		]);
		await resolve("accountDeletionTokenRepository").deleteByToken(delDrop);
		expect(await countRows(sql`SELECT COUNT(*) AS count FROM ${accountDeletionTokens} WHERE token = ${hashOneTimeToken(delDrop)}`)).toBe(0);
		expect(await countRows(sql`SELECT COUNT(*) AS count FROM ${accountDeletionTokens} WHERE token = ${hashOneTimeToken(delKeep)}`)).toBe(1);
	});

	it("leaves failed-send tokens inactive and unredeemable even when cleanup delete fails", async () => {
		vi.stubEnv("RESEND_API_KEY", "re_test_key");
		vi.spyOn(console, "error").mockImplementation(() => {});
		vi.spyOn(console, "log").mockImplementation(() => {});
		const user = await createUser({ emailVerified: true, password: "original-hash" });

		// Simulate Resend failing AND deleteByToken throwing for all three flows.
		sendMock.mockResolvedValue({ error: { message: "provider error" } });

		const resetRepo = resolve("passwordResetTokenRepository");
		vi.spyOn(resetRepo, "deleteByToken").mockRejectedValueOnce(new Error("cleanup failed"));
		expect(await resolve("passwordResetService").sendPasswordResetEmail(user.email)).toBe(false);
		const [resetRow] = await query<{ token: string; active: boolean }>(
			sql`SELECT token, active FROM password_reset_tokens WHERE user_id = ${user.id}`,
		);
		expect(resetRow?.active).toBe(false);
		expect(resetRow!.token).toBe(hashOneTimeToken(lastEmailedToken()));
		expect((await resolve("passwordResetService").completePasswordReset(lastEmailedToken(), "stolen-hash")).Success).toBe(false);
		expect(await storedPassword(user.id)).toBe("original-hash");

		const verifyRepo = resolve("emailVerificationTokenRepository");
		vi.spyOn(verifyRepo, "deleteByToken").mockRejectedValueOnce(new Error("cleanup failed"));
		expect(await resolve("emailService").sendVerificationEmail(user.id, user.email)).toBe(false);
		const [verifyRow] = await query<{ token: string; active: boolean }>(
			sql`SELECT token, active FROM email_verification_tokens WHERE user_id = ${user.id}`,
		);
		expect(verifyRow?.active).toBe(false);
		expect(verifyRow!.token).toBe(hashOneTimeToken(lastEmailedToken()));
		expect((await resolve("emailService").completeVerification(lastEmailedToken())).Success).toBe(false);

		const delRepo = resolve("accountDeletionTokenRepository");
		vi.spyOn(delRepo, "deleteByToken").mockRejectedValueOnce(new Error("cleanup failed"));
		expect(await resolve("emailService").sendAccountDeletionEmail(user.id)).toBe(false);
		const [delRow] = await query<{ token: string; active: boolean }>(
			sql`SELECT token, active FROM account_deletion_tokens WHERE user_id = ${user.id}`,
		);
		expect(delRow?.active).toBe(false);
		expect(delRow!.token).toBe(hashOneTimeToken(lastEmailedToken()));
		expect((await resolve("emailService").verifyAccountDeletionToken(user.id, lastEmailedToken())).Success).toBe(false);
	});
});

describe("review pass 1 hardening against PostgreSQL", () => {
	it("serializes password-reset issuance with an overlapping email change so the old address never gets a live token", async () => {
		vi.stubEnv("RESEND_API_KEY", "re_test_key");
		const user = await createUser({ emailVerified: true });
		const oldEmail = user.email;

		// Pause sendPasswordResetEmail right after its initial unlocked email lookup
		// so the email change commits before issuance enters the per-account lock.
		const userRepo = resolve("userRepository");
		const originalByEmail = userRepo.getUserByEmail.bind(userRepo);
		const initialReadDone = deferred();
		const emailChanged = deferred();
		vi.spyOn(userRepo, "getUserByEmail").mockImplementationOnce(async (email: string) => {
			const row = await originalByEmail(email);
			initialReadDone.release();
			await emailChanged.promise;
			return row;
		});

		const sendPromise = resolve("passwordResetService").sendPasswordResetEmail(oldEmail);
		await initialReadDone.promise;
		expect((await saveSettings(user, `moved-${oldEmail}`)).Success).toBe(true);
		emailChanged.release();

		expect(await sendPromise).toBe(false);
		expect(sendMock).not.toHaveBeenCalled();
		expect(await countRows(sql`SELECT COUNT(*) AS count FROM password_reset_tokens WHERE user_id = ${user.id}`)).toBe(0);
	});

	it("voids an in-flight account-deletion code when an email change commits while delivery is in flight", async () => {
		vi.stubEnv("RESEND_API_KEY", "re_test_key");
		const user = await createUser({ emailVerified: true });
		const inDelivery = deferred();
		const emailChanged = deferred();

		sendMock.mockImplementationOnce(async () => {
			inDelivery.release();
			await emailChanged.promise;
			return { error: null };
		});

		const sendPromise = resolve("emailService").sendAccountDeletionEmail(user.id);
		await inDelivery.promise;
		// While Resend is in flight, the user changes their email.
		expect((await saveSettings(user, `moved-${user.email}`)).Success).toBe(true);
		emailChanged.release();

		// Activation fails cleanly because the email change already deleted the inactive row.
		expect(await sendPromise).toBe(false);
		expect(await countRows(sql`SELECT COUNT(*) AS count FROM account_deletion_tokens WHERE user_id = ${user.id}`)).toBe(0);
	});

	it("re-checks the OAuth deletion token inside deleteAccount after locking, refusing when invalidated by an email change", async () => {
		const user = await createUser({ emailVerified: true });
		await getDb().update(users).set({ password: null }).where(eq(users.id, user.id));
		const deleteToken = `del-race-${user.id}-${Math.random().toString(16).slice(2)}`;
		await getDb().insert(accountDeletionTokens).values({
			user_id: user.id,
			token: hashOneTimeToken(deleteToken),
			expires_at: Math.floor(Date.now() / 1000) + 3600,
			active: true,
		});

		// Pre-check succeeds before the email change.
		expect((await resolve("emailService").verifyAccountDeletionToken(user.id, deleteToken)).Success).toBe(true);

		// Email change commits before deleteAccount acquires its locks (OAuth-only
		// user changes email using recent browser sign-in proof).
		expect((await resolve("settingsService").updateUserSettings(
			{ id: user.id, username: user.username, email: user.email, emailVerified: true },
			{ username: user.username, email: `moved-${user.email}`, timeZoneId: user.timezoneId, entryFillType: "end_time" },
			{ VerifiedPasswordHash: null, BrowserSignedInAt: Date.now() },
			{ HoldEmailChange: false },
		)).Success).toBe(true);

		// deleteAccount refuses without deleting the user row.
		await expect(
			resolve("userService").deleteAccount(user.id, { deletionToken: deleteToken }),
		).rejects.toThrow(InvalidAccountDeletionTokenError);
		expect(await countRows(sql`SELECT COUNT(*) AS count FROM users WHERE id = ${user.id}`)).toBe(1);
	});

	it("keeps an active deletion token intact when deleteAccount aborts before wiping", async () => {
		const user = await createUser({ emailVerified: true });
		await getDb().update(users).set({ password: null }).where(eq(users.id, user.id));
		const validToken = `del-keep-rb-${user.id}-${Math.random().toString(16).slice(2)}`;
		await getDb().insert(accountDeletionTokens).values({
			user_id: user.id,
			token: hashOneTimeToken(validToken),
			expires_at: Math.floor(Date.now() / 1000) + 3600,
			active: true,
		});

		// Submitting a wrong code rolls back without touching the valid token.
		await expect(
			resolve("userService").deleteAccount(user.id, { deletionToken: "wrong-code" }),
		).rejects.toThrow(InvalidAccountDeletionTokenError);
		expect((await resolve("emailService").verifyAccountDeletionToken(user.id, validToken)).Success).toBe(true);
	});

	it("deletes an OAuth-only account when a valid active deletion token is supplied", async () => {
		const user = await createUser({ emailVerified: true });
		await getDb().update(users).set({ password: null }).where(eq(users.id, user.id));
		const validToken = `del-valid-${user.id}-${Math.random().toString(16).slice(2)}`;
		await getDb().insert(accountDeletionTokens).values({
			user_id: user.id,
			token: hashOneTimeToken(validToken),
			expires_at: Math.floor(Date.now() / 1000) + 3600,
			active: true,
		});

		expect(await resolve("userService").deleteAccount(user.id, { deletionToken: validToken })).toEqual({ AppleAccessRemains: false });
		expect(await countRows(sql`SELECT COUNT(*) AS count FROM users WHERE id = ${user.id}`)).toBe(0);
		expect(await countRows(sql`SELECT COUNT(*) AS count FROM account_deletion_tokens WHERE user_id = ${user.id}`)).toBe(0);
	});

	it("sweeps unlocked expired reset tokens via SKIP LOCKED without blocking on a locked row", async () => {
		const user = await createUser({ emailVerified: true });
		const expiredAt = Math.floor(Date.now() / 1000) - 60;
		const lockedToken = `expired-locked-${user.id}-${Math.random().toString(16).slice(2)}`;
		const freeToken = `expired-free-${user.id}-${Math.random().toString(16).slice(2)}`;

		const [lockedRow] = await getDb().insert(passwordResetTokens).values({
			user_id: user.id,
			token: hashOneTimeToken(lockedToken),
			expires_at: expiredAt,
			active: true,
		}).returning({ id: passwordResetTokens.id });
		await getDb().insert(passwordResetTokens).values({
			user_id: user.id,
			token: hashOneTimeToken(freeToken),
			expires_at: expiredAt,
			active: true,
		});

		const rowLocked = deferred();
		const releaseLock = deferred();
		const holder = resolve("transactionManager").run(async () => {
			await getDb().execute(sql`SELECT id FROM password_reset_tokens WHERE id = ${lockedRow!.id} FOR UPDATE`);
			rowLocked.release();
			await releaseLock.promise;
		});

		await rowLocked.promise;
		// Housekeeping runs concurrently and completes immediately without blocking on lockedRow.
		await resolve("passwordResetTokenRepository").deleteExpiredOrById(-1, Math.floor(Date.now() / 1000));

		expect(await countRows(sql`SELECT COUNT(*) AS count FROM password_reset_tokens WHERE token = ${hashOneTimeToken(freeToken)}`)).toBe(0);
		expect(await countRows(sql`SELECT COUNT(*) AS count FROM password_reset_tokens WHERE token = ${hashOneTimeToken(lockedToken)}`)).toBe(1);

		releaseLock.release();
		await holder;
	});

	it("evaluates reset expiry after acquiring the token lock when the deadline passes while waiting", async () => {
		const user = await createUser({ emailVerified: true, password: "original-hash" });
		const expiresAt = Math.floor(Date.now() / 1000) + 2;
		const token = `expiring-under-lock-${user.id}-${Math.random().toString(16).slice(2)}`;
		const [inserted] = await getDb().insert(passwordResetTokens).values({
			user_id: user.id,
			token: hashOneTimeToken(token),
			expires_at: expiresAt,
			active: true,
		}).returning({ id: passwordResetTokens.id });

		const rowLocked = deferred();
		const releaseLock = deferred();
		// Hold a row lock on the token without deleting it while the clock crosses `expiresAt`.
		const blocker = resolve("transactionManager").run(async () => {
			await getDb().execute(sql`SELECT id FROM password_reset_tokens WHERE id = ${inserted!.id} FOR UPDATE`);
			rowLocked.release();
			await releaseLock.promise;
		});

		await rowLocked.promise;

		const repo = resolve("passwordResetTokenRepository");
		const originalConsume = repo.consumeTokenForUser.bind(repo);
		const enteredConsume = deferred();
		const consumeSpy = vi.spyOn(repo, "consumeTokenForUser").mockImplementationOnce(async (uid, tid) => {
			enteredConsume.release();
			return await originalConsume(uid, tid);
		});

		// Start completePasswordReset BEFORE expiry so it passes the pre-check and
		// enters consumeTokenForUser where it blocks on `FOR UPDATE`.
		const resetPromise = resolve("passwordResetService").completePasswordReset(token, "too-late-hash");
		await enteredConsume.promise;

		// Wait until wall clock strictly reaches `expiresAt`, then release the blocker.
		while (Math.floor(Date.now() / 1000) < expiresAt) {
			await new Promise((r) => setTimeout(r, 100));
		}
		releaseLock.release();
		await blocker;

		const result = await resetPromise;
		expect(consumeSpy).toHaveBeenCalledTimes(1);
		expect(result.Success).toBe(false);
		expect(await storedPassword(user.id)).toBe("original-hash");
	});
});

describe("review pass 2 hardening against PostgreSQL", () => {
	it("serializes reset completion with concurrent reset issuance so no live link sneaks in mid-reset", async () => {
		vi.stubEnv("RESEND_API_KEY", "re_test_key");
		const user = await createUser({ emailVerified: true, password: "original-hash" });
		const firstToken = await issueResetToken(user);

		// Pause completePasswordReset right after consuming tokens (still inside
		// its transaction holding `lockUserAuthTokens`, before `resetPassword` commits).
		const userRepo = resolve("userRepository");
		const originalResetPassword = userRepo.resetPassword.bind(userRepo);
		const consumedInTx = deferred();
		const allowCommit = deferred();
		vi.spyOn(userRepo, "resetPassword").mockImplementationOnce(async (uid, pw) => {
			consumedInTx.release();
			await allowCommit.promise;
			return await originalResetPassword(uid, pw);
		});

		const resetPromise = resolve("passwordResetService").completePasswordReset(firstToken, "chosen-new-hash");
		await consumedInTx.promise;

		let issuePromise: Promise<boolean> | undefined;
		try {
			// While completePasswordReset holds `lockUserAuthTokens`, start issuing a new link.
			// Track whether issuance manages to insert a row BEFORE completePasswordReset is released.
			const resetRepo = resolve("passwordResetTokenRepository");
			const originalCreate = resetRepo.createToken.bind(resetRepo);
			let insertedWhileResetPaused = false;
			let resetPaused = true;
			vi.spyOn(resetRepo, "createToken").mockImplementationOnce(async (row) => {
				if (resetPaused) insertedWhileResetPaused = true;
				return await originalCreate(row);
			});

			issuePromise = resolve("passwordResetService").sendPasswordResetEmail(user.email);

			// Observe PostgreSQL's `pg_locks` to prove issuance is actually blocked
			// waiting on this user's advisory lock (classid = 1145133395, objid = user.id).
			const deadline = Date.now() + 5000;
			let waitingOnAdvisoryLock = 0;
			while (waitingOnAdvisoryLock === 0 && Date.now() < deadline) {
				waitingOnAdvisoryLock = await countRows(sql`
					SELECT COUNT(*) AS count
					FROM pg_locks
					WHERE locktype = 'advisory'
					  AND classid = 1145133395
					  AND objid = ${user.id}
					  AND granted = false
				`);
				if (waitingOnAdvisoryLock === 0) {
					await new Promise((r) => setTimeout(r, 20));
				}
			}

			expect(waitingOnAdvisoryLock).toBeGreaterThanOrEqual(1);
			expect(insertedWhileResetPaused).toBe(false);

			resetPaused = false;
			allowCommit.release();

			expect((await resetPromise).Success).toBe(true);
			expect(await issuePromise).toBe(true);
			expect(insertedWhileResetPaused).toBe(false);
			expect(await storedPassword(user.id)).toBe("chosen-new-hash");
		} finally {
			allowCommit.release();
			await Promise.allSettled([resetPromise, issuePromise]);
		}
	});

	it("voids an in-flight reset link when completePasswordReset commits while delivery is in flight", async () => {
		vi.stubEnv("RESEND_API_KEY", "re_test_key");
		const user = await createUser({ emailVerified: true, password: "original-hash" });
		const existingToken = await issueResetToken(user);

		const inDelivery = deferred();
		const resetDone = deferred();
		sendMock.mockImplementationOnce(async () => {
			inDelivery.release();
			await resetDone.promise;
			return { error: null };
		});

		const issuePromise = resolve("passwordResetService").sendPasswordResetEmail(user.email);
		await inDelivery.promise;

		expect((await resolve("passwordResetService").completePasswordReset(existingToken, "chosen-new-hash")).Success).toBe(true);
		resetDone.release();

		// Activation returns false because completePasswordReset deleted the inactive row too.
		expect(await issuePromise).toBe(false);
		expect(await countRows(sql`SELECT COUNT(*) AS count FROM password_reset_tokens WHERE user_id = ${user.id}`)).toBe(0);
	});

	it("refuses sendVerificationEmail without inserting or mailing when an email change committed after initial lookup", async () => {
		vi.stubEnv("RESEND_API_KEY", "re_test_key");
		const user = await createUser({ emailVerified: false });
		const oldEmail = user.email;

		// Simulate startVerification reading `oldEmail`, then settings moving the
		// account to `newEmail` before sendVerificationEmail acquires the lock.
		expect((await saveSettings(user, `moved-${oldEmail}`)).Success).toBe(true);

		expect(await resolve("emailService").sendVerificationEmail(user.id, oldEmail)).toBe(false);
		expect(sendMock).not.toHaveBeenCalled();
		expect(await countRows(sql`SELECT COUNT(*) AS count FROM email_verification_tokens WHERE user_id = ${user.id}`)).toBe(0);
	});
});

describe("account security policy (#287)", () => {
	async function accountRow(id: number) {
		const [row] = await getDb()
			.select({ password: users.password, email_verified: users.email_verified, session_version: users.session_version })
			.from(users)
			.where(eq(users.id, id));
		return row!;
	}

	async function keyCount(userId: number): Promise<number> {
		return (await getDb().select({ id: apiKeys.id }).from(apiKeys).where(eq(apiKeys.user_id, userId))).length;
	}

	it("a new account starts at session version 0", async () => {
		const user = await createUser();
		expect((await accountRow(user.id)).session_version).toBe(0);
		expect(await resolve("userService").getAccountAccess(user.id)).toMatchObject({ Exists: true, SessionVersion: 0 });
	});

	it("a completed reset ends every session and every API key, and verifies the address (SEC-11, ACC-5)", async () => {
		const squatted = await createUser({ emailVerified: false, password: "squatter-hash" });
		const other = await createUser();
		await createApiKey(squatted.id, { name: "squatter device" });
		await createApiKey(squatted.id, { name: "squatter integration" });
		await createApiKey(other.id);

		const token = await issueResetToken(squatted);
		expect((await resolve("passwordResetService").completePasswordReset(token, "owner-hash")).Success).toBe(true);

		expect(await accountRow(squatted.id)).toEqual({ password: "owner-hash", email_verified: true, session_version: 1 });
		expect(await keyCount(squatted.id)).toBe(0);
		// Nobody else's keys or sessions.
		expect(await keyCount(other.id)).toBe(1);
		expect((await accountRow(other.id)).session_version).toBe(0);
	});

	it("a reset that verifies a squatted address unlinks the squatter's Google and Apple sign-ins (review pass 1)", async () => {
		const squatted = await createUser({ emailVerified: false, googleId: `g-${Date.now()}`, appleId: `a-${Date.now()}` });
		const token = await issueResetToken(squatted);

		expect((await resolve("passwordResetService").completePasswordReset(token, "owner-hash")).Success).toBe(true);

		const [row] = await getDb().select({ google_id: users.google_id, apple_id: users.apple_id }).from(users).where(eq(users.id, squatted.id));
		expect(row).toEqual({ google_id: null, apple_id: null });
	});

	it("a reset on an already verified account keeps its linked sign-ins", async () => {
		const googleId = `g-kept-${Date.now()}`;
		const owner = await createUser({ emailVerified: true, googleId });
		const token = await issueResetToken(owner);

		expect((await resolve("passwordResetService").completePasswordReset(token, "new-hash")).Success).toBe(true);

		const [row] = await getDb().select({ google_id: users.google_id }).from(users).where(eq(users.id, owner.id));
		expect(row!.google_id).toBe(googleId);
	});

	it("an unverified account is sent a reset link (ACC-5)", async () => {
		vi.stubEnv("RESEND_API_KEY", "re_test_key");
		const user = await createUser({ emailVerified: false });

		expect(await resolve("passwordResetService").sendPasswordResetEmail(user.email)).toBe(true);
		const token = lastEmailedToken();
		expect((await resolve("passwordResetService").completePasswordReset(token, "chosen-hash")).Success).toBe(true);
		expect(await accountRow(user.id)).toMatchObject({ email_verified: true, session_version: 1 });
	});

	it("a password change raises the version, keeps the keys, and cancels outstanding reset links (ACC-4)", async () => {
		const user = await createUser({ password: "old-hash" });
		await createApiKey(user.id);
		const pendingLink = await issueResetToken(user);

		expect(await resolve("userService").changePassword(user.id, "old-hash", "new-hash")).toBe(1);

		expect(await accountRow(user.id)).toMatchObject({ password: "new-hash", session_version: 1 });
		expect(await keyCount(user.id)).toBe(1);
		const reset = await resolve("passwordResetService").completePasswordReset(pendingLink, "attacker-hash");
		expect(reset.Success).toBe(false);
		expect(await storedPassword(user.id)).toBe("new-hash");
	});

	it("a password change loses to a password that changed since it was verified", async () => {
		const user = await createUser({ password: "old-hash" });
		const token = await issueResetToken(user);
		expect((await resolve("passwordResetService").completePasswordReset(token, "reset-hash")).Success).toBe(true);

		expect(await resolve("userService").changePassword(user.id, "old-hash", "change-hash")).toBeNull();
		expect(await accountRow(user.id)).toMatchObject({ password: "reset-hash", session_version: 1 });
	});

	it("a key is minted only under the account's current session version", async () => {
		const user = await createUser();
		const repo = resolve("apiKeyRepository");
		const row = (hash: string) => ({ user_id: user.id, key_hash: hash, name: "k", permission: "edit" as const, created_at: Date.now() });

		expect(await repo.createApiKey(row(`h-${user.id}-a`), 0)).toEqual(expect.any(Number));
		expect(await repo.createApiKey(row(`h-${user.id}-b`), 1)).toBeNull();
		expect(await keyCount(user.id)).toBe(1);
	});

	it("a key minted with the old credential while a reset commits does not survive it (review pass 1)", async () => {
		const user = await createUser({ password: "old-hash" });
		const token = await issueResetToken(user);

		// Pause the reset right after it raised the version (holding the row's
		// update lock), before it deletes the keys and commits.
		const userRepo = resolve("userRepository");
		const originalResetPassword = userRepo.resetPassword.bind(userRepo);
		const raised = deferred();
		const allowCommit = deferred();
		vi.spyOn(userRepo, "resetPassword").mockImplementationOnce(async (uid, pw) => {
			const version = await originalResetPassword(uid, pw);
			raised.release();
			await allowCommit.promise;
			return version;
		});

		const resetPromise = resolve("passwordResetService").completePasswordReset(token, "new-hash");
		await raised.promise;

		// Issued under version 0, the one the old password was read with.
		// Settle it into a value at once: it rejects as soon as the reset commits,
		// which can be before this test gets round to awaiting it, and an
		// unawaited rejection fails the whole run.
		const mint = resolve("apiKeyService")
			.createApiKey(user.id, "attacker device", "edit", 0)
			.catch((error: unknown) => error);
		await new Promise((r) => setTimeout(r, 100));
		allowCommit.release();

		expect((await resetPromise).Success).toBe(true);
		expect(await mint).toBeInstanceOf(CredentialSupersededError);
		expect(await keyCount(user.id)).toBe(0);
	});

	it("a link asked for by a session a reset is ending cannot re-link what the reset removed (review pass 2)", async () => {
		// Nothing linked yet, so the link's own pre-checks pass and only the
		// claim's version guard can stop it.
		const squatted = await createUser({ emailVerified: false });
		const token = await issueResetToken(squatted);

		const userRepo = resolve("userRepository");
		const originalResetPassword = userRepo.resetPassword.bind(userRepo);
		const raised = deferred();
		const allowCommit = deferred();
		vi.spyOn(userRepo, "resetPassword").mockImplementationOnce(async (uid, pw) => {
			const version = await originalResetPassword(uid, pw);
			raised.release();
			await allowCommit.promise;
			return version;
		});

		const resetPromise = resolve("passwordResetService").completePasswordReset(token, "owner-hash");
		await raised.promise;

		// The squatter's session (version 0) links a fresh Google identity.
		const link = resolve("userService").tryLinkGoogleAccount(
			squatted.id,
			{ GoogleUserId: `g-new-${Date.now()}`, Email: "elsewhere@integration.test", EmailVerified: false },
			0,
		);
		await new Promise((r) => setTimeout(r, 100));
		allowCommit.release();

		expect((await resetPromise).Success).toBe(true);
		expect(await link).toBe("conflict");
		const [row] = await getDb().select({ google_id: users.google_id }).from(users).where(eq(users.id, squatted.id));
		expect(row!.google_id).toBeNull();
	});
});
