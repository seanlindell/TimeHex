import { readFile } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import { getDb } from "~~/shared/db";
import { hashOneTimeToken } from "~~/app/utils/server/repositories/oneTimeToken";
import { query, countRows } from "../helpers/database";
import { resolve } from "../helpers/container";
import { createUser } from "../helpers/factories";

const { sendMock } = vi.hoisted(() => ({ sendMock: vi.fn() }));
vi.mock("resend", () => ({
	Resend: class {
		emails = { send: sendMock };
	},
}));

/**
 * #286 against PostgreSQL: rate-limit keys that cannot overflow
 * `rate_limits.key` (SEC2-3), IPv6 clients counted per /64 (SEC-12), and
 * one-time tokens stored as digests, including the rows migration 0035
 * rewrites (SEC-14).
 */

const unique = () => Math.random().toString(16).slice(2);

beforeEach(() => {
	sendMock.mockReset();
	sendMock.mockResolvedValue({ error: null });
});

afterEach(() => {
	vi.unstubAllEnvs();
	vi.restoreAllMocks();
});

describe("rate limits (#286)", () => {
	// SEC2-3: `li_email:` plus a 250-character email used to overflow
	// varchar(255); the store errored and the limit let every attempt through.
	it("enforces the per-email sign-in limits for a 250-character email", async () => {
		const email = `${unique()}${"a".repeat(220)}@example.com`.slice(0, 238) + "@example.com";
		expect(email.length).toBe(250);
		const service = resolve("rateLimitService");
		const ip = `198.51.100.${Math.floor(Math.random() * 250) + 1}`;

		for (let i = 0; i < 10; i++) {
			expect((await service.consume("loginEmailIp", email, ip)).Allowed).toBe(true);
		}
		expect((await service.consume("loginEmailIp", email, ip)).Allowed).toBe(false);
		expect((await service.consume("loginEmail", email, ip)).Allowed).toBe(true);
		expect((await service.consume("forgotPasswordEmail", email, ip)).Allowed).toBe(true);
		expect((await service.consume("deviceTokenEmail", email, ip)).Allowed).toBe(true);

		// Stored as digests: no row holds the address itself.
		expect(await countRows(sql`SELECT COUNT(*) AS count FROM rate_limits WHERE key LIKE ${`%${email.slice(0, 40)}%`}`)).toBe(0);
	});

	// SEC-12: a client handed a /64 does not get a fresh budget per address.
	it("counts every address in an IPv6 /64 against one budget", async () => {
		const service = resolve("rateLimitService");
		const prefix = `2001:db8:${(Math.floor(Math.random() * 0xffff)).toString(16)}:${(Math.floor(Math.random() * 0xffff)).toString(16)}`;

		for (let i = 1; i <= 5; i++) {
			expect((await service.consume("signupIp", `${prefix}::${i}`)).Allowed).toBe(true);
		}
		expect((await service.consume("signupIp", `${prefix}::ffff`)).Allowed).toBe(false);
		// The next /64 is somebody else.
		expect((await service.consume("signupIp", `${prefix.replace(/:[0-9a-f]+$/, ":0")}::1`)).Allowed).toBe(true);
	});
});

describe("one-time tokens stored as digests (#286, SEC-14)", () => {
	it("stores the digest of the emailed reset token and redeems the token itself", async () => {
		vi.stubEnv("RESEND_API_KEY", "re_test_key");
		const user = await createUser({ emailVerified: true, password: "old-hash" });

		expect(await resolve("passwordResetService").sendPasswordResetEmail(user.email)).toBe(true);
		const html = String((sendMock.mock.calls.at(-1)![0] as { html: string }).html);
		const token = /token=([0-9a-f-]{36})/.exec(html)![1]!;

		const rows = await query<{ token: string }>(sql`SELECT token FROM password_reset_tokens WHERE user_id = ${user.id}`);
		expect(rows).toEqual([{ token: hashOneTimeToken(token) }]);
		// The stored digest is not itself a usable token.
		expect((await resolve("passwordResetService").completePasswordReset(rows[0]!.token, "stolen")).Success).toBe(false);
		expect((await resolve("passwordResetService").completePasswordReset(token, "new-hash")).Success).toBe(true);
	});

	it("stores the digest of the verification and deletion tokens", async () => {
		vi.stubEnv("RESEND_API_KEY", "re_test_key");
		const user = await createUser({ emailVerified: false });

		expect(await resolve("emailService").sendVerificationEmail(user.id, user.email)).toBe(true);
		const verifyToken = /token=([0-9a-f-]{36})/.exec(String((sendMock.mock.calls.at(-1)![0] as { html: string }).html))![1]!;
		expect(await query(sql`SELECT token FROM email_verification_tokens WHERE user_id = ${user.id}`)).toEqual([{ token: hashOneTimeToken(verifyToken) }]);
		expect((await resolve("emailService").completeVerification(verifyToken)).Success).toBe(true);

		expect(await resolve("emailService").sendAccountDeletionEmail(user.id)).toBe(true);
		const deleteToken = /<strong>([0-9a-f-]{36})<\/strong>/.exec(String((sendMock.mock.calls.at(-1)![0] as { html: string }).html))![1]!;
		expect(await query(sql`SELECT token FROM account_deletion_tokens WHERE user_id = ${user.id}`)).toEqual([{ token: hashOneTimeToken(deleteToken) }]);
		expect((await resolve("emailService").verifyAccountDeletionToken(user.id, deleteToken)).Success).toBe(true);
	});

	// Links sent before the release keep working: the migration's digest is
	// the one the app computes, and it leaves a digest alone.
	it("migration 0035 rewrites plaintext rows to the app's digest, once", async () => {
		const user = await createUser({ emailVerified: true, password: "old-hash" });
		const resetToken = crypto.randomUUID();
		const verifyToken = crypto.randomUUID();
		const deleteToken = crypto.randomUUID();
		const expiresAt = Math.floor(Date.now() / 1000) + 3600;
		await query(sql`INSERT INTO password_reset_tokens (user_id, token, expires_at) VALUES (${user.id}, ${resetToken}, ${expiresAt})`);
		await query(sql`INSERT INTO email_verification_tokens (user_id, sent_to, token, expires_at) VALUES (${user.id}, ${user.email}, ${verifyToken}, ${expiresAt})`);
		await query(sql`INSERT INTO account_deletion_tokens (user_id, token, expires_at) VALUES (${user.id}, ${deleteToken}, ${expiresAt})`);

		const migration = await readFile("drizzle/0035_hash_one_time_tokens.sql", "utf8");
		for (let run = 0; run < 2; run++) {
			for (const statement of migration.split("--> statement-breakpoint")) {
				await getDb().execute(sql.raw(statement));
			}
		}

		expect(await query(sql`SELECT token FROM password_reset_tokens WHERE user_id = ${user.id}`)).toEqual([{ token: hashOneTimeToken(resetToken) }]);
		expect(await query(sql`SELECT token FROM email_verification_tokens WHERE user_id = ${user.id}`)).toEqual([{ token: hashOneTimeToken(verifyToken) }]);
		expect(await query(sql`SELECT token FROM account_deletion_tokens WHERE user_id = ${user.id}`)).toEqual([{ token: hashOneTimeToken(deleteToken) }]);

		expect((await resolve("emailService").verifyAccountDeletionToken(user.id, deleteToken)).Success).toBe(true);
		expect((await resolve("passwordResetService").completePasswordReset(resetToken, "new-hash")).Success).toBe(true);
	});
});
