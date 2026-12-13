import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { getDb } from "~~/shared/db";
import { settings, users } from "~~/shared/db/schema";
import { UserIdentityConflictError } from "~~/app/utils/server/repositories/interfaces/IUserRepository";
import { hashOneTimeToken } from "~~/app/utils/server/repositories/oneTimeToken";
import { resolve } from "../helpers/container";
import { countRows, query } from "../helpers/database";
import { createUser, timezoneIdFor } from "../helpers/factories";

function uniqueDomainEmail(prefix: string): string {
	return `${prefix}_${randomBytes(6).toString("hex")}@integration.test`;
}

/** Inserts a legacy user row directly via Drizzle, bypassing repository normalization. */
async function insertLegacyUser(email: string, options: { emailVerified?: boolean; googleId?: string | null; appleId?: string | null; password?: string | null } = {}) {
	const timezoneId = await timezoneIdFor("America/New_York");
	const username = `legacy_${randomBytes(4).toString("hex")}`;
	const [inserted] = await getDb()
		.insert(users)
		.values({
			username,
			email,
			email_verified: options.emailVerified ?? false,
			password: options.password === undefined ? "legacy-hash" : options.password,
			google_id: options.googleId ?? null,
			apple_id: options.appleId ?? null,
		})
		.returning({ id: users.id });

	await getDb().insert(settings).values({
		user_id: inserted!.id,
		timezone_id: timezoneId,
		entry_fill_type: "end_time",
		goal_percentage_calculation_type: "weight_per_goal",
	});

	return { id: inserted!.id, username, email, timezoneId };
}

async function storedUser(id: number) {
	const [row] = await getDb().select().from(users).where(eq(users.id, id));
	return row!;
}

describe("email normalization, legacy collisions, and signup races (#284)", () => {
	describe("canonicalized writes and case-insensitive lookups (SEC-7, USE-5)", () => {
		it("stores email trimmed and lower-cased and resolves lookups in any case or padding", async () => {
			const userService = resolve("userService");
			const canonical = uniqueDomainEmail("canon");
			const mixed = `  ${canonical.slice(0, 1).toUpperCase()}${canonical.slice(1).replace("@", "@").toUpperCase()} \t`;

			const userId = await userService.createUser({
				username: "Alice",
				email: mixed,
				password: "hash",
				emailVerified: false,
			}, true);

			expect((await storedUser(userId)).email).toBe(canonical);
			expect((await userService.getUserByEmail(canonical))?.Id).toBe(userId);
			expect((await userService.getUserByEmail(canonical.toUpperCase()))?.Id).toBe(userId);
			expect((await userService.getUserByEmail(`  ${canonical.toUpperCase()}  `))?.Id).toBe(userId);
		});

		it("prevents creating a second account for an existing address in another case or padding", async () => {
			const userService = resolve("userService");
			const canonical = uniqueDomainEmail("dup");
			await insertLegacyUser(`  ${canonical[0]!.toUpperCase()}${canonical.slice(1)}  `, { emailVerified: true });

			await expect(
				userService.createUser({
					username: "Duplicate",
					email: canonical,
					password: "hash",
					emailVerified: false,
				}, true),
			).rejects.toBeInstanceOf(UserIdentityConflictError);
		});

		it("resolves and deduplicates legacy rows padded with Unicode whitespace such as NBSP and BOM", async () => {
			const userService = resolve("userService");
			const canonical = uniqueDomainEmail("unicode_pad");
			const padded = `\uFEFF\u00A0${canonical[0]!.toUpperCase()}${canonical.slice(1)}\u00A0\u3000`;
			const legacy = await insertLegacyUser(padded, { emailVerified: true });

			expect((await userService.getUserByEmail(canonical))?.Id).toBe(legacy.id);
			expect((await userService.getUserByEmail(padded))?.Id).toBe(legacy.id);
			await expect(
				userService.createUser({
					username: "UnicodeDup",
					email: canonical,
					password: "hash",
					emailVerified: false,
				}, true),
			).rejects.toBeInstanceOf(UserIdentityConflictError);
		});

		it("agrees between JS and PostgreSQL on non-ASCII addresses with SpecialCasing characters like Greek sigma", async () => {
			const userService = resolve("userService");
			const suffix = randomBytes(4).toString("hex");
			const stored = `ΟΣ_${suffix}@example.test`;
			const legacy = await insertLegacyUser(stored, { emailVerified: true });

			expect((await userService.getUserByEmail(stored))?.Id).toBe(legacy.id);
			expect((await userService.getUserByEmail(`  ΟΣ_${suffix}@EXAMPLE.TEST  `))?.Id).toBe(legacy.id);
			await expect(
				userService.createUser({
					username: "SigmaDup",
					email: `ΟΣ_${suffix}@EXAMPLE.TEST`,
					password: "hash",
					emailVerified: false,
				}, true),
			).rejects.toBeInstanceOf(UserIdentityConflictError);
		});

		it("turns two simultaneous signups for the same address in different cases into one success and one UserIdentityConflictError (DAT-11)", async () => {
			const userService = resolve("userService");
			const canonical = uniqueDomainEmail("race");

			const outcomes = await Promise.allSettled([
				userService.createUser({ username: "First", email: canonical.toUpperCase(), password: "hash", emailVerified: false }, true),
				userService.createUser({ username: "Second", email: ` ${canonical} `, password: "hash", emailVerified: false }, true),
			]);

			const fulfilled = outcomes.filter((o) => o.status === "fulfilled");
			const rejected = outcomes.filter((o): o is PromiseRejectedResult => o.status === "rejected");

			expect(fulfilled).toHaveLength(1);
			expect(rejected).toHaveLength(1);
			expect(rejected[0]!.reason).toBeInstanceOf(UserIdentityConflictError);
			expect(await countRows(sql`SELECT COUNT(*) AS count FROM users WHERE lower(btrim(email, E' \t\r\n')) = ${canonical}`)).toBe(1);
		});
	});

	describe("deterministic behaviour when legacy rows collide by case or whitespace", () => {
		it("prefers a verified legacy account over an earlier unverified one, regardless of lookup casing", async () => {
			const userService = resolve("userService");
			const canonical = uniqueDomainEmail("collide_ver");
			const mixed = `${canonical[0]!.toUpperCase()}${canonical.slice(1)}`;

			const unverifiedOlder = await insertLegacyUser(mixed, { emailVerified: false });
			const verifiedNewer = await insertLegacyUser(canonical, { emailVerified: true });
			expect(unverifiedOlder.id).toBeLessThan(verifiedNewer.id);

			expect((await userService.getUserByEmail(mixed))?.Id).toBe(verifiedNewer.id);
			expect((await userService.getUserByEmail(canonical))?.Id).toBe(verifiedNewer.id);
			expect((await userService.getUserByEmail(` ${canonical.toUpperCase()} `))?.Id).toBe(verifiedNewer.id);
		});

		it("breaks ties among equally verified legacy accounts by earliest id, regardless of lookup casing", async () => {
			const userService = resolve("userService");
			const canonical = uniqueDomainEmail("collide_tie");
			const mixed = `${canonical[0]!.toUpperCase()}${canonical.slice(1)}`;

			const older = await insertLegacyUser(mixed, { emailVerified: true });
			const newer = await insertLegacyUser(canonical, { emailVerified: true });
			expect(older.id).toBeLessThan(newer.id);

			expect((await userService.getUserByEmail(canonical))?.Id).toBe(older.id);
			expect((await userService.getUserByEmail(mixed))?.Id).toBe(older.id);
			expect((await userService.getUserByEmail(canonical.toUpperCase()))?.Id).toBe(older.id);

			// Administrative callers can list every colliding account to disambiguate explicitly.
			const all = await userService.getUsersByEmail(canonical.toUpperCase());
			expect(all.map((u) => u.Id)).toEqual([older.id, newer.id]);
		});

		it("binds authenticated password reset to the signed-in user id even when legacy rows collide by case", async () => {
			const canonical = uniqueDomainEmail("collide_reset");
			const mixed = `${canonical[0]!.toUpperCase()}${canonical.slice(1)}`;
			const older = await insertLegacyUser(mixed, { emailVerified: true });
			const newer = await insertLegacyUser(canonical, { emailVerified: true });

			const passwordResetService = resolve("passwordResetService");
			const prevKey = process.env.RESEND_API_KEY;
			process.env.RESEND_API_KEY = "re_test_key";
			const originalFetch = globalThis.fetch;
			globalThis.fetch = (async () =>
				new Response(JSON.stringify({ id: "email-id" }), {
					status: 200,
					headers: { "content-type": "application/json" },
				})) as typeof fetch;
			try {
				const sent = await passwordResetService.sendPasswordResetEmailForUser(newer.id);
				expect(sent).toBe(true);
			} finally {
				globalThis.fetch = originalFetch;
				if (prevKey === undefined) delete process.env.RESEND_API_KEY;
				else process.env.RESEND_API_KEY = prevKey;
			}

			expect(await countRows(sql`SELECT COUNT(*) AS count FROM password_reset_tokens WHERE user_id = ${newer.id} AND active = true`)).toBe(1);
			expect(await countRows(sql`SELECT COUNT(*) AS count FROM password_reset_tokens WHERE user_id = ${older.id}`)).toBe(0);
		});

		it("matches a single legacy mixed-case verified account during OAuth sign-in, and refuses to guess when two legacy rows collide", async () => {
			const userService = resolve("userService");

			// Single legacy mixed-case verified account: matches and links cleanly.
			const singleCanonical = uniqueDomainEmail("oauth_single");
			const singleLegacy = await insertLegacyUser(` ${singleCanonical.toUpperCase()} `, { emailVerified: true });
			const singleOutcome = await userService.findOrCreateGoogleUser(
				{ GoogleUserId: `g-${singleLegacy.id}`, Username: "Single", Email: singleCanonical, EmailVerified: true },
				"America/New_York",
				true,
			);
			expect(singleOutcome).toMatchObject({ Status: "ok", UserId: singleLegacy.id });
			expect((await storedUser(singleLegacy.id)).google_id).toBe(`g-${singleLegacy.id}`);

			// Two legacy colliding rows: refuses implicit email merge rather than guessing.
			const collideCanonical = uniqueDomainEmail("oauth_collide");
			const first = await insertLegacyUser(collideCanonical.toUpperCase(), { emailVerified: true });
			const second = await insertLegacyUser(collideCanonical, { emailVerified: true });
			const collideGoogle = await userService.findOrCreateGoogleUser(
				{ GoogleUserId: `g-collide-${first.id}`, Username: "Collide", Email: collideCanonical, EmailVerified: true },
				"America/New_York",
				true,
			);
			const collideApple = await userService.findOrCreateAppleUser(
				{ AppleUserId: `a-collide-${first.id}`, Email: collideCanonical, EmailVerified: true, IsPrivateEmail: false },
				"Collide",
				"America/New_York",
				true,
			);
			expect(collideGoogle).toEqual({ Status: "identity_conflict" });
			expect(collideApple).toEqual({ Status: "identity_conflict" });
			expect((await storedUser(first.id)).google_id).toBeNull();
			expect((await storedUser(second.id)).google_id).toBeNull();
			expect((await storedUser(first.id)).apple_id).toBeNull();
			expect((await storedUser(second.id)).apple_id).toBeNull();
		});

		it("lets a legacy mixed-case account save other settings when a lowercase colliding row exists", async () => {
			const settingsService = resolve("settingsService");
			const canonical = uniqueDomainEmail("settings_collide");
			const mixed = `${canonical[0]!.toUpperCase()}${canonical.slice(1)}`;

			const mixedUser = await insertLegacyUser(mixed, { emailVerified: true });
			await insertLegacyUser(canonical, { emailVerified: false });

			const result = await settingsService.updateUserSettings(
				{ id: mixedUser.id, username: mixedUser.username, email: mixedUser.email, emailVerified: true },
				{
					username: "Renamed Legacy",
					email: mixed,
					timeZoneId: mixedUser.timezoneId,
					entryFillType: "end_time",
				},
				{ VerifiedPasswordHash: null, BrowserSignedInAt: null },
			);

			expect(result).toMatchObject({ Success: true, MarkEmailVerified: true, Username: "Renamed Legacy", Email: mixed });
			const after = await storedUser(mixedUser.id);
			expect(after.username).toBe("Renamed Legacy");
			expect(after.email).toBe(mixed);
			expect(after.email_verified).toBe(true);
		});
	});

	describe("case-only email change and verification links (ACC-9)", () => {
		it("does not un-verify the account, require a password, or void tokens when only letter case changes", async () => {
			const settingsService = resolve("settingsService");
			const user = await createUser({ emailVerified: true, password: "real-password-hash" });
			const token = `reset-${user.id}-${randomBytes(4).toString("hex")}`;
			await query(sql`
				INSERT INTO password_reset_tokens (user_id, token, expires_at)
				VALUES (${user.id}, ${hashOneTimeToken(token)}, ${Math.floor(Date.now() / 1000) + 3600})
			`);

			const result = await settingsService.updateUserSettings(
				{ id: user.id, username: user.username, email: user.email, emailVerified: true },
				{
					username: user.username,
					email: user.email.toUpperCase(),
					timeZoneId: user.timezoneId,
					entryFillType: "end_time",
				},
				{ VerifiedPasswordHash: null, BrowserSignedInAt: null },
			);

			expect(result).toMatchObject({ Success: true, MarkEmailVerified: true, Email: user.email });
			const after = await storedUser(user.id);
			expect(after.email).toBe(user.email);
			expect(after.email_verified).toBe(true);
			expect(await countRows(sql`SELECT COUNT(*) AS count FROM password_reset_tokens WHERE token = ${hashOneTimeToken(token)}`)).toBe(1);
		});

		it("honors a verification link sent to a legacy mixed-case address after a settings save canonicalizes it", async () => {
			const canonical = uniqueDomainEmail("verify_case");
			const mixed = `${canonical[0]!.toUpperCase()}${canonical.slice(1)}`;
			const legacy = await insertLegacyUser(mixed, { emailVerified: false });
			const token = `verify-${legacy.id}-${randomBytes(4).toString("hex")}`;
			await query(sql`
				INSERT INTO email_verification_tokens (user_id, sent_to, token, expires_at)
				VALUES (${legacy.id}, ${mixed}, ${hashOneTimeToken(token)}, ${Math.floor(Date.now() / 1000) + 3600})
			`);

			const saved = await resolve("settingsService").updateUserSettings(
				{ id: legacy.id, username: legacy.username, email: mixed, emailVerified: false },
				{
					username: legacy.username,
					email: canonical,
					timeZoneId: legacy.timezoneId,
					entryFillType: "end_time",
				},
				{ VerifiedPasswordHash: null, BrowserSignedInAt: null },
			);
			expect(saved).toMatchObject({ Success: true, Email: canonical });
			expect((await storedUser(legacy.id)).email).toBe(canonical);

			const verified = await resolve("emailService").completeVerification(token);
			expect(verified).toEqual({ Success: true, Message: "Email verified" });
			expect((await storedUser(legacy.id)).email_verified).toBe(true);
		});

		it("refuses changing email to another account's address in a different letter case", async () => {
			const otherCanonical = uniqueDomainEmail("other_case");
			await insertLegacyUser(otherCanonical.toUpperCase(), { emailVerified: true });
			const user = await createUser({ emailVerified: true, password: "real-password-hash" });

			const result = await resolve("settingsService").updateUserSettings(
				{ id: user.id, username: user.username, email: user.email, emailVerified: true },
				{
					username: user.username,
					email: otherCanonical,
					timeZoneId: user.timezoneId,
					entryFillType: "end_time",
				},
				{ VerifiedPasswordHash: "real-password-hash", BrowserSignedInAt: null },
			);

			expect(result).toEqual({ Success: false, Message: "Email already in use", MarkEmailVerified: false });
		});
	});
});
