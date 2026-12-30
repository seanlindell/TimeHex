import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import { exportPKCS8, generateKeyPair } from "jose";
import { hashOneTimeToken } from "~~/app/utils/server/repositories/oneTimeToken";
import { resolve } from "../helpers/container";
import { query, waitForBlockedStatement } from "../helpers/database";
import { createUser } from "../helpers/factories";

/**
 * The Sign in with Apple refresh tokens kept so that they can be revoked: that
 * an account has them only while an Apple ID is linked to it, whatever the
 * order things happen in. Apple itself is a stubbed `fetch`.
 */

const NATIVE = "net.timehex.app";
const WEB = "net.timehex.web";

let revoked: string[];
let appleStatus: number;

beforeEach(async () => {
	const { privateKey } = await generateKeyPair("ES256", { extractable: true });
	vi.stubEnv("NUXT_SESSION_PASSWORD", "a-test-session-password-of-32-characters");
	vi.stubEnv("NUXT_OAUTH_APPLE_TEAM_ID", "TEAM123");
	vi.stubEnv("NUXT_OAUTH_APPLE_KEY_ID", "KEY123");
	vi.stubEnv("NUXT_OAUTH_APPLE_PRIVATE_KEY", await exportPKCS8(privateKey));
	vi.spyOn(console, "error").mockImplementation(() => {});
	revoked = [];
	appleStatus = 200;
	vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
		const params = new URLSearchParams(String(init?.body));
		revoked.push(`${params.get("client_id")}:${params.get("token")}`);
		return new Response(null, { status: appleStatus });
	});
});

afterEach(() => {
	vi.unstubAllEnvs();
	vi.restoreAllMocks();
});

async function linkedUser(options: { emailVerified?: boolean } = {}) {
	const appleId = `apple-${Date.now()}-${Math.random().toString(16).slice(2)}`;
	return { ...await createUser({ appleId, ...options }), appleId };
}

async function save(user: { id: number; appleId: string }, clientId: string, token: string): Promise<void> {
	const service = resolve("appleTokenService");
	await service.saveToken(user.id, user.appleId, service.sealToken(clientId, token));
}

async function storedClients(userId: number): Promise<string[]> {
	const rows = await query<{ client_id: string }>(sql`
		SELECT client_id FROM apple_refresh_tokens WHERE user_id = ${userId} ORDER BY client_id`);
	return rows.map((row) => row.client_id);
}

describe("saving a token", () => {
	it("keeps one per client, the latest, and never in the clear", async () => {
		const user = await linkedUser();
		await save(user, NATIVE, "first");
		await save(user, NATIVE, "second");
		await save(user, WEB, "web");

		expect(await storedClients(user.id)).toEqual([NATIVE, WEB]);
		const rows = await query<{ sealed_token: string }>(sql`SELECT sealed_token FROM apple_refresh_tokens WHERE user_id = ${user.id}`);
		expect(rows.every((row) => row.sealed_token.startsWith("v1."))).toBe(true);

		await resolve("userService").deleteAccount(user.id);
		expect(revoked.sort()).toEqual([`${NATIVE}:second`, `${WEB}:web`]);
	});

	it("saves nothing for an Apple ID the account does not have", async () => {
		const user = await linkedUser();
		await save({ id: user.id, appleId: "someone-else" }, NATIVE, "token");
		expect(await storedClients(user.id)).toEqual([]);
	});
});

describe("deleting the account", () => {
	it("revokes its tokens and nobody else's", async () => {
		const user = await linkedUser();
		const other = await linkedUser();
		await save(user, NATIVE, "mine");
		await save(other, NATIVE, "theirs");

		expect(await resolve("userService").deleteAccount(user.id)).toEqual({ AppleAccessRemains: false });

		expect(revoked).toEqual([`${NATIVE}:mine`]);
		expect(await storedClients(user.id)).toEqual([]);
		expect(await storedClients(other.id)).toEqual([NATIVE]);
	});

	it("goes through when Apple refuses, and says that access remains", async () => {
		appleStatus = 400;
		const user = await linkedUser();
		await save(user, NATIVE, "mine");

		expect(await resolve("userService").deleteAccount(user.id)).toEqual({ AppleAccessRemains: true });
		expect(await query(sql`SELECT id FROM users WHERE id = ${user.id}`)).toHaveLength(0);
	});

	it("says that access remains for a linked account that never stored a token", async () => {
		const user = await linkedUser();
		expect(await resolve("userService").deleteAccount(user.id)).toEqual({ AppleAccessRemains: true });
		expect(revoked).toEqual([]);
	});

	it("keeps the tokens, unrevoked, when the deletion rolls back", async () => {
		const user = await linkedUser();
		await save(user, NATIVE, "mine");
		vi.spyOn(resolve("userRepository"), "deleteUserById").mockRejectedValueOnce(new Error("simulated failure"));

		await expect(resolve("userService").deleteAccount(user.id)).rejects.toThrow("simulated failure");

		expect(await storedClients(user.id)).toEqual([NATIVE]);
		expect(revoked).toEqual([]);
	});

	// A sign-in saves its token after it has already been decided, so it can
	// arrive while the account is being deleted.
	it("is not blocked by a sign-in saving its token at the same moment", async () => {
		const user = await linkedUser();
		const userRepository = resolve("userRepository");
		const deleteUser = userRepository.deleteUserById.bind(userRepository);
		let deletionHoldsLock!: () => void;
		const reached = new Promise<void>((done) => { deletionHoldsLock = done; });
		let release!: () => void;
		const proceed = new Promise<void>((done) => { release = done; });
		vi.spyOn(userRepository, "deleteUserById").mockImplementationOnce(async (userId) => {
			deletionHoldsLock();
			await proceed;
			return await deleteUser(userId);
		});

		const deleting = resolve("userService").deleteAccount(user.id);
		let saving: Promise<void> | undefined;
		try {
			await Promise.race([reached, deleting]);
			saving = save(user, NATIVE, "late");
			await waitForBlockedStatement("pg_advisory_xact_lock");
		} finally {
			release();
			await Promise.allSettled([deleting, saving]);
		}

		expect(await deleting).toEqual({ AppleAccessRemains: true });

		expect(await query(sql`SELECT id FROM users WHERE id = ${user.id}`)).toHaveLength(0);
		expect(await storedClients(user.id)).toEqual([]);
	});
});

describe("losing the Apple link another way", () => {
	it("revokes the tokens when Apple is unlinked, and keeps them when it is the only sign-in", async () => {
		const user = await linkedUser();
		await save(user, NATIVE, "mine");
		await query(sql`UPDATE users SET password = NULL WHERE id = ${user.id}`);
		expect(await resolve("userService").unlinkAppleAccount(user.id)).toBe("only_method");
		expect(await storedClients(user.id)).toEqual([NATIVE]);

		await query(sql`UPDATE users SET password = 'hash' WHERE id = ${user.id}`);
		expect(await resolve("userService").unlinkAppleAccount(user.id)).toBe("unlinked");
		expect(await storedClients(user.id)).toEqual([]);
		expect(revoked).toEqual([`${NATIVE}:mine`]);
	});

	it.each([
		{ emailVerified: false, left: [] },
		{ emailVerified: true, left: [NATIVE] },
	])("a password reset (address verified: $emailVerified) leaves $left", async ({ emailVerified, left }) => {
		const user = await linkedUser({ emailVerified });
		await save(user, NATIVE, "mine");
		const token = `reset-${user.appleId}`;
		await query(sql`
			INSERT INTO password_reset_tokens (user_id, token, expires_at, active)
			VALUES (${user.id}, ${hashOneTimeToken(token)}, ${Math.floor(Date.now() / 1000) + 3600}, true)`);

		expect((await resolve("passwordResetService").completePasswordReset(token, "new-hash")).Success).toBe(true);

		expect(await storedClients(user.id)).toEqual(left);
	});
});
