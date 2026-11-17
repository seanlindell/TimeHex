import { afterEach, describe, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import { getDb } from "~~/shared/db";
import { users } from "~~/shared/db/schema";
import { countRows, query } from "../helpers/database";
import { resolve } from "../helpers/container";
import { createUser, type TestUser } from "../helpers/factories";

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
		VALUES (${user.id}, ${sentTo}, ${token}, ${Math.floor(Date.now() / 1000) + 3600})
	`);
	return token;
}

async function storedUser(id: number) {
	const [row] = await getDb().select().from(users).where(eq(users.id, id));
	return row!;
}

const changeEmail = (user: TestUser, email: string) =>
	resolve("settingsService").updateUserSettings(
		{ id: user.id, username: user.username, email: user.email, emailVerified: false },
		{ username: user.username, email, timeZoneId: user.timezoneId, entryFillType: "end_time" },
		{ PasswordVerified: true, BrowserSignedInAt: null },
	);

describe("email verification is bound to the address it was sent to", () => {
	afterEach(() => vi.restoreAllMocks());

	it("verifies the account when its email is still the address the link went to", async () => {
		const user = await createUser({ emailVerified: false });
		const token = await issueToken(user);

		expect(await resolve("emailService").completeVerification(token)).toEqual({ Success: true, Message: "Email verified" });

		expect((await storedUser(user.id)).email_verified).toBe(true);
		expect(await countRows(sql`SELECT COUNT(*) AS count FROM email_verification_tokens WHERE token = ${token}`)).toBe(0);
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

	it("keeps the links when a save leaves the email alone", async () => {
		const user = await createUser({ emailVerified: false });
		const token = await issueToken(user);

		expect((await changeEmail(user, user.email)).Success).toBe(true);

		expect((await resolve("emailService").completeVerification(token)).Success).toBe(true);
	});
});
