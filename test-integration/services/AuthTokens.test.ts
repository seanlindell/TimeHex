import { afterEach, describe, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import { getDb } from "~~/shared/db";
import { accountDeletionTokens, emailVerificationTokens, passwordResetTokens, users } from "~~/shared/db/schema";
import { countRows, query } from "../helpers/database";
import { resolve } from "../helpers/container";
import { createUser, type TestUser } from "../helpers/factories";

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

async function issueResetToken(user: TestUser): Promise<string> {
	const token = `reset-${user.id}-${Math.random().toString(16).slice(2)}`;
	await query(sql`
		INSERT INTO password_reset_tokens (user_id, token, expires_at)
		VALUES (${user.id}, ${token}, ${Math.floor(Date.now() / 1000) + 3600})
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
	);
}

afterEach(() => {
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

		expect(await countRows(sql`SELECT COUNT(*) AS count FROM password_reset_tokens WHERE token = ${theirs}`)).toBe(1);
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
			token: deleteToken,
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
			token: deleteToken,
			expires_at: Math.floor(Date.now() / 1000) + 3600,
		});

		// Padded, as a client might send it: the same address once trimmed.
		expect((await saveSettings(user, ` ${user.email} `)).Success).toBe(true);

		expect(await countRows(sql`SELECT COUNT(*) AS count FROM ${passwordResetTokens} WHERE token = ${resetToken}`)).toBe(1);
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
			{ user_id: user.id, sent_to: user.email, token: verifyKeep, expires_at: expiresAt },
			{ user_id: user.id, sent_to: user.email, token: verifyDrop, expires_at: expiresAt },
		]);
		await resolve("emailVerificationTokenRepository").deleteByToken(verifyDrop);
		expect(await countRows(sql`SELECT COUNT(*) AS count FROM ${emailVerificationTokens} WHERE token = ${verifyDrop}`)).toBe(0);
		expect(await countRows(sql`SELECT COUNT(*) AS count FROM ${emailVerificationTokens} WHERE token = ${verifyKeep}`)).toBe(1);

		const resetKeep = await issueResetToken(user);
		const resetDrop = await issueResetToken(user);
		await resolve("passwordResetTokenRepository").deleteByToken(resetDrop);
		expect(await countRows(sql`SELECT COUNT(*) AS count FROM ${passwordResetTokens} WHERE token = ${resetDrop}`)).toBe(0);
		expect(await countRows(sql`SELECT COUNT(*) AS count FROM ${passwordResetTokens} WHERE token = ${resetKeep}`)).toBe(1);

		const delKeep = `del-keep-${user.id}`;
		const delDrop = `del-drop-${user.id}`;
		await getDb().insert(accountDeletionTokens).values([
			{ user_id: user.id, token: delKeep, expires_at: expiresAt },
			{ user_id: user.id, token: delDrop, expires_at: expiresAt },
		]);
		await resolve("accountDeletionTokenRepository").deleteByToken(delDrop);
		expect(await countRows(sql`SELECT COUNT(*) AS count FROM ${accountDeletionTokens} WHERE token = ${delDrop}`)).toBe(0);
		expect(await countRows(sql`SELECT COUNT(*) AS count FROM ${accountDeletionTokens} WHERE token = ${delKeep}`)).toBe(1);
	});
});
