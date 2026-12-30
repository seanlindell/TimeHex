import { afterEach, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import { resolve } from "../helpers/container";
import { query, waitForBlockedStatement } from "../helpers/database";
import { createUser } from "../helpers/factories";
import type { AccountDeletionOutcome } from "~~/app/utils/server/services/interfaces/IUserService";
import { sha256Hex } from "~~/app/utils/server/rateLimitKeys";

/**
 * What account deletion leaves behind outside the tables that reference
 * `users` (#283): the rate limiters' counters (INT-5), the violation log
 * (SEC-15), the deleted account's other sessions (DAT-13, USE2-5), and a
 * dashboard save racing the deletion.
 */

afterEach(() => vi.restoreAllMocks());

async function insertViolation(action: string, keyType: "ip" | "email" | "user", key: string): Promise<void> {
	await query(sql`
		INSERT INTO rate_limit_violations (action, key, key_type, source_ip, window_start, attempts, first_seen_at, occurred_at)
		VALUES (${action}, ${key}, ${keyType}, '203.0.113.9', 0, 1, 0, 0)`);
}

async function violationKeys(keys: string[]): Promise<string[]> {
	const rows = await query<{ key: string }>(sql`
		SELECT key FROM rate_limit_violations WHERE key IN (${sql.join(keys.map((k) => sql`${k}`), sql`, `)}) ORDER BY key`);
	return rows.map((row) => row.key);
}

async function counterKeys(keys: string[]): Promise<string[]> {
	const rows = await query<{ key: string }>(sql`
		SELECT key FROM rate_limits WHERE key IN (${sql.join(keys.map((k) => sql`${k}`), sql`, `)}) ORDER BY key`);
	return rows.map((row) => row.key);
}

describe("account deletion and the rate-limit records", () => {
	it("removes the violations and counters that name the account, and only those", async () => {
		const user = await createUser();
		const other = await createUser();
		const email = user.email.toLowerCase();
		const ip = `198.51.100.${user.id % 250}`;

		await insertViolation("dataExport", "user", String(user.id));
		await insertViolation("loginEmail", "email", email);
		await insertViolation("loginIp", "ip", ip);
		await insertViolation("dataExport", "user", String(other.id));

		const rateLimitService = resolve("rateLimitService");
		await rateLimitService.consume("dataExport", String(user.id));
		await rateLimitService.consume("loginEmail", email);
		await rateLimitService.consume("loginIp", ip);
		await rateLimitService.consume("dataExport", String(other.id));

		const violations = [String(user.id), email, ip, String(other.id)];
		// An email counter is stored under the digest of the address (#286).
		const counters = [`export:${user.id}`, `li_email:${sha256Hex(email)}`, `li_ip:${ip}`, `export:${other.id}`];
		expect(await violationKeys(violations)).toEqual([...violations].sort());
		expect(await counterKeys(counters)).toEqual([...counters].sort());

		expect(await resolve("userService").deleteAccount(user.id)).toEqual({ AppleAccessRemains: false });

		expect(await violationKeys(violations)).toEqual([ip, String(other.id)].sort());
		expect(await counterKeys(counters)).toEqual([`li_ip:${ip}`, `export:${other.id}`].sort());
	});

	it("keeps the account's violations when the deletion rolls back", async () => {
		const user = await createUser();
		await insertViolation("dataExport", "user", String(user.id));
		const userRepository = resolve("userRepository");
		vi.spyOn(userRepository, "deleteUserById").mockRejectedValueOnce(new Error("simulated failure"));

		await expect(resolve("userService").deleteAccount(user.id)).rejects.toThrow("simulated failure");

		expect(await violationKeys([String(user.id)])).toEqual([String(user.id)]);
	});
});

describe("the account state the session gate reads", () => {
	it("tells a deleted account from a live one", async () => {
		const user = await createUser();
		const userService = resolve("userService");

		expect(await userService.getAccountAccess(user.id)).toEqual({ Exists: true, SuspendedUntil: null, SessionVersion: 0 });

		await userService.deleteAccount(user.id);

		expect(await userService.getAccountAccess(user.id)).toEqual({ Exists: false });
	});
});

describe("a dashboard save racing an account deletion", () => {
	// The save replaces the layout under the account's dashboard lock. A
	// deletion that did not take it could run while the save's new widgets
	// were inserted but not committed: its widget delete would not see them,
	// and its user-row delete would then fail on their foreign key.
	it("lets the deletion wait for the save and then remove its widgets", async () => {
		const user = await createUser();
		const repository = resolve("dashboardWidgetRepository");
		const insert = repository.insertWidgets.bind(repository);

		let inserted!: () => void;
		const reachedInsert = new Promise<void>((done) => { inserted = done; });
		let release!: () => void;
		const proceed = new Promise<void>((done) => { release = done; });
		vi.spyOn(repository, "insertWidgets").mockImplementationOnce(async (rows) => {
			const result = await insert(rows);
			inserted();
			await proceed;
			return result;
		});

		const saving = resolve("dashboardWidgetService").saveDashboardWidgets(user.id, [{ widgetType: "current-flow" }]);
		let deleting: Promise<AccountDeletionOutcome> | undefined;
		try {
			await Promise.race([reachedInsert, saving]);
			deleting = resolve("userService").deleteAccount(user.id);
			await waitForBlockedStatement("pg_advisory_xact_lock");
		} finally {
			release();
			await Promise.allSettled([saving, deleting]);
		}

		expect((await saving).Success).toBe(true);
		expect(await deleting).toEqual({ AppleAccessRemains: false });
		expect(await query(sql`SELECT id FROM dashboard_widgets WHERE user_id = ${user.id}`)).toHaveLength(0);
		expect(await query(sql`SELECT id FROM users WHERE id = ${user.id}`)).toHaveLength(0);
	});
});
