import { describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { getDb } from "~~/shared/db";
import { users } from "~~/shared/db/schema";
import { hashOneTimeToken } from "~~/app/utils/server/repositories/oneTimeToken";
import { countRows, query } from "../helpers/database";
import { resolve } from "../helpers/container";
import { createUser, type TestUser } from "../helpers/factories";

/**
 * An email change waits for the new address to confirm it (#319): the account
 * keeps its address, its verification, its reset links and its sign-in until
 * the link mailed to the new address is followed. Against PostgreSQL, so the
 * one-per-account index, the hashed tokens, the order of the writes and the
 * unique email index are the real ones.
 */

async function storedUser(id: number) {
	const [row] = await getDb().select().from(users).where(eq(users.id, id));
	return row!;
}

/** Ask for a change the way the settings endpoint does on an instance with email, and activate it as a delivered mail would. */
async function requestChange(user: TestUser, email: string) {
	const { password } = await storedUser(user.id);
	const result = await resolve("settingsService").updateUserSettings(
		{ id: user.id, username: user.username, email: user.email, emailVerified: true },
		{ username: user.username, email, timeZoneId: user.timezoneId, entryFillType: "end_time" },
		{ VerifiedPasswordHash: password, BrowserSignedInAt: null },
		{ HoldEmailChange: true },
	);
	expect(result.Success).toBe(true);
	const pending = result.PendingEmailChange!;
	expect(await resolve("emailChangeRequestRepository").activateByToken(pending.Token)).toBe(true);
	return pending;
}

async function issueResetLink(user: TestUser): Promise<string> {
	const token = `reset-${user.id}-${Math.random().toString(16).slice(2)}`;
	await query(sql`
		INSERT INTO password_reset_tokens (user_id, token, expires_at)
		VALUES (${user.id}, ${hashOneTimeToken(token)}, ${Math.floor(Date.now() / 1000) + 3600})
	`);
	return token;
}

describe("a held email change (#319)", () => {
	it("keeps the account on its address until the new one confirms, then moves it verified", async () => {
		const user = await createUser({ emailVerified: true });
		const newEmail = `new_${user.email}`;
		const resetLink = await issueResetLink(user);

		const pending = await requestChange(user, newEmail);

		// Nothing about the account moved: its address, its verification,
		// the reset link its owner holds, and sign-in by the new address.
		const before = await storedUser(user.id);
		expect(before.email).toBe(user.email);
		expect(before.email_verified).toBe(true);
		expect(await resolve("passwordResetTokenRepository").getTokenByToken(resetLink)).not.toBeNull();
		expect(await resolve("userRepository").getUserByEmail(newEmail)).toBeNull();
		expect(await resolve("settingsService").getUserSettings(user.id)).toMatchObject({
			Email: user.email,
			PendingEmail: newEmail,
			PendingEmailExpiresAt: pending.ExpiresAt,
		});
		// Only digests are stored.
		const [row] = await query<{ token: string; cancel_token: string }>(
			sql`SELECT token, cancel_token FROM email_change_requests WHERE user_id = ${user.id}`,
		);
		expect(row).toEqual({ token: hashOneTimeToken(pending.Token), cancel_token: hashOneTimeToken(pending.CancelToken) });

		expect(await resolve("emailService").confirmEmailChange(pending.Token)).toEqual({ Success: true, Message: "Email changed" });

		const after = await storedUser(user.id);
		expect(after.email).toBe(newEmail);
		expect(after.email_verified).toBe(true);
		// The reset link went to the old address: it dies with the change.
		expect(await resolve("passwordResetTokenRepository").getTokenByToken(resetLink)).toBeNull();
		expect(await countRows(sql`SELECT COUNT(*) AS count FROM email_change_requests WHERE user_id = ${user.id}`)).toBe(0);
		// A link works once.
		expect((await resolve("emailService").confirmEmailChange(pending.Token)).Success).toBe(false);
	});

	it("keeps one request per account: a second replaces the first, whose link stops working", async () => {
		const user = await createUser({ emailVerified: true });

		const first = await requestChange(user, `typo_${user.email}`);
		const second = await requestChange(user, `meant_${user.email}`);

		expect(await countRows(sql`SELECT COUNT(*) AS count FROM email_change_requests WHERE user_id = ${user.id}`)).toBe(1);
		expect((await resolve("emailService").confirmEmailChange(first.Token)).Success).toBe(false);
		expect((await storedUser(user.id)).email).toBe(user.email);
		expect((await resolve("emailService").confirmEmailChange(second.Token)).Success).toBe(true);
		expect((await storedUser(user.id)).email).toBe(`meant_${user.email}`);
	});

	it("does not confirm a request whose confirmation mail never went out", async () => {
		const user = await createUser({ emailVerified: true });
		const { password } = await storedUser(user.id);
		const result = await resolve("settingsService").updateUserSettings(
			{ id: user.id, username: user.username, email: user.email, emailVerified: true },
			{ username: user.username, email: `new_${user.email}`, timeZoneId: user.timezoneId, entryFillType: "end_time" },
			{ VerifiedPasswordHash: password, BrowserSignedInAt: null },
		);

		expect((await resolve("emailService").confirmEmailChange(result.PendingEmailChange!.Token)).Success).toBe(false);
		expect((await resolve("settingsService").getUserSettings(user.id))!.PendingEmail).toBeNull();
	});

	it("refuses an expired link and leaves the account alone", async () => {
		const user = await createUser({ emailVerified: true });
		const pending = await requestChange(user, `new_${user.email}`);
		await query(sql`UPDATE email_change_requests SET expires_at = ${Math.floor(Date.now() / 1000) - 1} WHERE user_id = ${user.id}`);

		const result = await resolve("emailService").confirmEmailChange(pending.Token);

		expect(result.Success).toBe(false);
		expect(result.Message).toMatch(/expired/);
		expect((await storedUser(user.id)).email).toBe(user.email);
		expect((await resolve("settingsService").getUserSettings(user.id))!.PendingEmail).toBeNull();
	});

	it("refuses, and rolls back, when another account has taken the address meanwhile", async () => {
		const user = await createUser({ emailVerified: true });
		const other = await createUser({ emailVerified: true });
		const contested = `contested_${user.email}`;
		const pending = await requestChange(user, contested);
		const resetLink = await issueResetLink(user);
		await getDb().update(users).set({ email: contested }).where(eq(users.id, other.id));

		const result = await resolve("emailService").confirmEmailChange(pending.Token);

		expect(result).toMatchObject({ Success: false, Message: expect.stringMatching(/Another account/) });
		expect((await storedUser(user.id)).email).toBe(user.email);
		// The links deleted on the way to the refusal are rolled back with it.
		expect(await resolve("passwordResetTokenRepository").getTokenByToken(resetLink)).not.toBeNull();
	});

	it("lets the owner withdraw it from settings", async () => {
		const user = await createUser({ emailVerified: true });
		const pending = await requestChange(user, `new_${user.email}`);

		expect(await resolve("settingsService").cancelEmailChange(user.id)).toBe(true);
		expect(await resolve("settingsService").cancelEmailChange(user.id)).toBe(false);

		expect((await resolve("emailService").confirmEmailChange(pending.Token)).Success).toBe(false);
		expect((await storedUser(user.id)).email).toBe(user.email);
	});

	it("is withdrawn by the old address's cancel link, which also ends every session", async () => {
		const user = await createUser({ emailVerified: true });
		const pending = await requestChange(user, `new_${user.email}`);
		const versionBefore = (await storedUser(user.id)).session_version;

		expect(await resolve("emailService").cancelEmailChangeByLink(pending.CancelToken)).toEqual({ Success: true, Message: "Email change cancelled" });

		const after = await storedUser(user.id);
		expect(after.email).toBe(user.email);
		expect(after.session_version).toBe(versionBefore + 1);
		expect((await resolve("emailService").confirmEmailChange(pending.Token)).Success).toBe(false);
		// Used once: a second press signs no one out again.
		expect((await resolve("emailService").cancelEmailChangeByLink(pending.CancelToken)).Success).toBe(false);
		expect((await storedUser(user.id)).session_version).toBe(versionBefore + 1);
	});

	it("does not take the cancel token as a confirmation, nor the confirmation as a cancel", async () => {
		const user = await createUser({ emailVerified: true });
		const pending = await requestChange(user, `new_${user.email}`);

		expect((await resolve("emailService").confirmEmailChange(pending.CancelToken)).Success).toBe(false);
		expect((await resolve("emailService").cancelEmailChangeByLink(pending.Token)).Success).toBe(false);
		expect(await countRows(sql`SELECT COUNT(*) AS count FROM email_change_requests WHERE user_id = ${user.id}`)).toBe(1);
	});

	it("is withdrawn by a completed password reset", async () => {
		const user = await createUser({ emailVerified: true });
		const pending = await requestChange(user, `new_${user.email}`);
		const resetLink = await issueResetLink(user);

		expect((await resolve("passwordResetService").completePasswordReset(resetLink, "new-hash")).Success).toBe(true);

		expect((await resolve("emailService").confirmEmailChange(pending.Token)).Success).toBe(false);
		expect((await storedUser(user.id)).email).toBe(user.email);
	});

	it("goes with the account when it is deleted", async () => {
		const user = await createUser({ emailVerified: true });
		await requestChange(user, `new_${user.email}`);

		expect(await resolve("userService").deleteAccount(user.id)).toEqual({ AppleAccessRemains: false });

		expect(await countRows(sql`SELECT COUNT(*) AS count FROM email_change_requests WHERE user_id = ${user.id}`)).toBe(0);
	});

	it("is dropped when the change applies at once on an instance without email", async () => {
		const user = await createUser({ emailVerified: true });
		const pending = await requestChange(user, `new_${user.email}`);
		const { password } = await storedUser(user.id);

		const result = await resolve("settingsService").updateUserSettings(
			{ id: user.id, username: user.username, email: user.email, emailVerified: true },
			{ username: user.username, email: `other_${user.email}`, timeZoneId: user.timezoneId, entryFillType: "end_time" },
			{ VerifiedPasswordHash: password, BrowserSignedInAt: null },
			{ HoldEmailChange: false },
		);

		expect(result).toMatchObject({ Success: true, EmailChanged: true });
		expect((await storedUser(user.id)).email).toBe(`other_${user.email}`);
		expect((await resolve("emailService").confirmEmailChange(pending.Token)).Success).toBe(false);
	});
});
