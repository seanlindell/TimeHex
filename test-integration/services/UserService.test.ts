import { describe, it, expect, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import { getDb } from "~~/shared/db";
import { accountDeletionTokens, emailVerificationTokens, passwordResetTokens, userTimezoneHistory, users } from "~~/shared/db/schema";
import { SignupsClosedError } from "~~/app/utils/server/services/interfaces/IUserService";
import { s256Challenge } from "~~/app/utils/server/services/ClientAuthorizationService";
import { countRows } from "../helpers/database";
import { resolve } from "../helpers/container";
import {
	createApiKey,
	createBrowserTrigger,
	createBucket,
	createDashboardWidget,
	createDayRecord,
	createEntry,
	createFlow,
	createGoal,
	createGoalOverride,
	createTag,
	createUser,
	type TestUser,
} from "../helpers/factories";

/**
 * Account deletion, which is the one operation in the app that touches every
 * table at once.
 *
 * `UserService.deleteAccount` deletes twenty tables' worth of rows in a fixed
 * order inside one transaction. Nothing about that order is checkable against
 * mocks — they accept any sequence — and getting it wrong does not leave
 * orphans, it fails outright on a foreign key. So this test builds an account
 * with a row in every table the deletion names and then deletes it.
 */

/**
 * Every table `deleteAccount` clears, as a count of what an account still has
 * in it. `:user` stands in for the account id, which is a number this file
 * generated rather than anything from outside.
 */
const USER_OWNED_TABLE_COUNTS: Record<string, string> = {
	entry_tags: "SELECT COUNT(*) AS count FROM entry_tags WHERE entry_id IN (SELECT id FROM time_entries WHERE user_id = :user)",
	flow_tags: "SELECT COUNT(*) AS count FROM flow_tags WHERE flow_id IN (SELECT id FROM time_flows WHERE user_id = :user)",
	tags: "SELECT COUNT(*) AS count FROM tags WHERE user_id = :user",
	time_flows: "SELECT COUNT(*) AS count FROM time_flows WHERE user_id = :user",
	time_entries: "SELECT COUNT(*) AS count FROM time_entries WHERE user_id = :user",
	day_records: "SELECT COUNT(*) AS count FROM day_records WHERE user_id = :user",
	day_record_goal_instances:
		"SELECT COUNT(*) AS count FROM day_record_goal_instances WHERE day_record_id IN (SELECT id FROM day_records WHERE user_id = :user)",
	time_goals: "SELECT COUNT(*) AS count FROM time_goals WHERE user_id = :user",
	time_goal_periods: "SELECT COUNT(*) AS count FROM time_goal_periods WHERE user_id = :user",
	time_goal_ranges:
		"SELECT COUNT(*) AS count FROM time_goal_ranges WHERE time_goal_id IN (SELECT id FROM time_goals WHERE user_id = :user)",
	time_goal_buckets:
		"SELECT COUNT(*) AS count FROM time_goal_buckets WHERE time_goal_id IN (SELECT id FROM time_goals WHERE user_id = :user)",
	time_goal_overrides:
		"SELECT COUNT(*) AS count FROM time_goal_overrides WHERE time_goal_id IN (SELECT id FROM time_goals WHERE user_id = :user)",
	time_buckets: "SELECT COUNT(*) AS count FROM time_buckets WHERE user_id = :user",
	settings: "SELECT COUNT(*) AS count FROM settings WHERE user_id = :user",
	user_timezone_history: "SELECT COUNT(*) AS count FROM user_timezone_history WHERE user_id = :user",
	api_keys: "SELECT COUNT(*) AS count FROM api_keys WHERE user_id = :user",
	email_verification_tokens: "SELECT COUNT(*) AS count FROM email_verification_tokens WHERE user_id = :user",
	password_reset_tokens: "SELECT COUNT(*) AS count FROM password_reset_tokens WHERE user_id = :user",
	account_deletion_tokens: "SELECT COUNT(*) AS count FROM account_deletion_tokens WHERE user_id = :user",
	dashboard_widgets: "SELECT COUNT(*) AS count FROM dashboard_widgets WHERE user_id = :user",
	browser_triggers: "SELECT COUNT(*) AS count FROM browser_triggers WHERE user_id = :user",
	client_authorization_codes: "SELECT COUNT(*) AS count FROM client_authorization_codes WHERE user_id = :user",
	users: "SELECT COUNT(*) AS count FROM users WHERE id = :user",
};

/** What the account still has in every one of those tables. */
async function remainingRowsByTable(userId: number): Promise<Record<string, number>> {
	const counts: Record<string, number> = {};

	for (const [table, statement] of Object.entries(USER_OWNED_TABLE_COUNTS)) {
		counts[table] = await countRows(sql.raw(statement.replaceAll(":user", String(userId))));
	}

	return counts;
}

/** The same shape as `remainingRowsByTable`, with every table at `expected`. */
function everyTable(expected: number): Record<string, number> {
	return Object.fromEntries(Object.keys(USER_OWNED_TABLE_COUNTS).map((table) => [table, expected]));
}

/** Fills in every table for one account, and returns the ids worth checking afterwards. */
async function createFullyPopulatedAccount(): Promise<{
	user: TestUser;
	goalId: number;
	bucketId: number;
	entryId: number;
	dayRecordId: number;
}> {
	const user = await createUser();
	const bucketId = await createBucket(user.id);
	const tagId = await createTag(user.id);
	const entryId = await createEntry(user.id, { bucketId, startTime: 1_700_000_000, endTime: 1_700_003_600 });
	const flowId = await createFlow(user.id, { bucketId, startTime: 1_700_007_200 });
	const goalId = await createGoal(user.id, { bucketIds: [bucketId] });

	await resolve("tagRepository").createEntryTags(entryId, [tagId]);
	await resolve("tagRepository").createFlowTags(flowId, [tagId]);
	await createGoalOverride(goalId, { date: "2023-11-14" });
	const dayRecordId = await createDayRecord(user.id, { date: "2023-11-14", goalId, duration: 3600 });
	await createApiKey(user.id);
	await createDashboardWidget(user.id);
	await createBrowserTrigger(user.id);
	await resolve("clientAuthorizationService").authorizeClient(user.id, 0, s256Challenge("v".repeat(43)), "Firefox");

	await getDb().insert(userTimezoneHistory).values({
		user_id: user.id,
		timezone_id: user.timezoneId,
		changed_at: 1_700_000_000,
		changed_by: "integration test",
	});
	await getDb()
		.insert(emailVerificationTokens)
		.values({ user_id: user.id, sent_to: user.email, token: `verify-${user.id}`, expires_at: 1_800_000_000 });
	await getDb()
		.insert(passwordResetTokens)
		.values({ user_id: user.id, token: `reset-${user.id}`, expires_at: 1_800_000_000 });
	await getDb()
		.insert(accountDeletionTokens)
		.values({ user_id: user.id, token: `delete-${user.id}`, expires_at: 1_800_000_000 });

	return { user, goalId, bucketId, entryId, dayRecordId };
}

describe("UserService.deleteAccount", () => {
	const userService = resolve("userService");

	it("removes every row the account owns, in an order the foreign keys accept", async () => {
		const { user } = await createFullyPopulatedAccount();

		// Sanity: the account really does have something in each of these, so
		// the assertion after the deletion is not trivially satisfied.
		const before = await remainingRowsByTable(user.id);
		expect(Object.entries(before).filter(([, count]) => count === 0)).toEqual([]);

		expect(await userService.deleteAccount(user.id)).toEqual({ AppleAccessRemains: false });

		// Compared table by table in one assertion, so a failure names every
		// table that still has rows rather than the first one.
		expect(await remainingRowsByTable(user.id)).toEqual(everyTable(0));
	});

	it("clears the goal's ranges, bucket links and overrides too", async () => {
		// These hang off the goal rather than off the user, so they are the rows
		// most easily missed — and a missed one is a foreign key error on the
		// goal delete, not a leftover.
		const { user, goalId } = await createFullyPopulatedAccount();

		await userService.deleteAccount(user.id);

		expect(await countRows(sql`SELECT COUNT(*) AS count FROM time_goal_ranges WHERE time_goal_id = ${goalId}`)).toBe(0);
		expect(await countRows(sql`SELECT COUNT(*) AS count FROM time_goal_buckets WHERE time_goal_id = ${goalId}`)).toBe(0);
		expect(await countRows(sql`SELECT COUNT(*) AS count FROM time_goal_overrides WHERE time_goal_id = ${goalId}`)).toBe(0);
	});

	it("clears the day record's goal instances, which are reached through the day record", async () => {
		const { user, dayRecordId } = await createFullyPopulatedAccount();

		await userService.deleteAccount(user.id);

		expect(
			await countRows(sql`SELECT COUNT(*) AS count FROM day_record_goal_instances WHERE day_record_id = ${dayRecordId}`),
		).toBe(0);
	});

	it("leaves another account untouched", async () => {
		const doomed = await createFullyPopulatedAccount();
		const bystander = await createFullyPopulatedAccount();

		await userService.deleteAccount(doomed.user.id);

		const survivors = await remainingRowsByTable(bystander.user.id);
		expect(Object.entries(survivors).filter(([, count]) => count === 0)).toEqual([]);
	});
});

/**
 * The first-run gate (#128): with SIGNUPS_ENABLED unset an instance takes
 * signups only while it has no account, and `createUser` enforces that inside
 * its transaction under an advisory lock. The suite shares one database and
 * every test creates its own user, so the empty side of the rule — and the
 * race the lock exists for — is the unit suite's; this is the real lock, the
 * real query and the real rollback on the side a shared database can observe.
 */
describe("UserService first-account gate", () => {
	const input = (email: string) => ({ username: "late", email, emailVerified: true, timezone: "Europe/London" });

	it("is closed once any account exists and configuration does not open it", async () => {
		await createUser();

		expect(await resolve("userRepository").hasAnyUser()).toBe(true);
		expect(await resolve("userService").areSignupsOpen(false)).toBe(false);
		expect(await resolve("userService").areSignupsOpen(true)).toBe(true);
	});

	it("refuses a creation with signups off and leaves no trace of it", async () => {
		await createUser();
		const email = `late_${Date.now()}_${Math.random().toString(16).slice(2)}@example.com`;

		await expect(resolve("userService").createUser(input(email), false)).rejects.toBeInstanceOf(SignupsClosedError);

		expect(await getDb().select({ id: users.id }).from(users).where(eq(users.email, email))).toEqual([]);
	});

	it("creates the account when configuration opens signups", async () => {
		await createUser();
		const email = `late_${Date.now()}_${Math.random().toString(16).slice(2)}@example.com`;

		const userId = await resolve("userService").createUser(input(email), true);

		expect(await countRows(sql`SELECT COUNT(*) AS count FROM settings WHERE user_id = ${userId}`)).toBe(1);
	});
});

/**
 * Provider sign-in by email (hackathon security review S2, account
 * pre-hijacking). A Google or Apple sign-in whose verified email matches a
 * local account merges into it only when that account proved the address too;
 * otherwise whoever signed up first with someone else's email would receive
 * their provider identity. Checked against the real lookup, which matches by
 * email or provider id in one query.
 */
describe("UserService provider sign-in by email", () => {
	it("refuses to attach Google to an account whose address is unverified, and changes nothing", async () => {
		const squatted = await createUser({ emailVerified: false, password: "squatter-hash" });

		const outcome = await resolve("userService").findOrCreateGoogleUser(
			{ GoogleUserId: `g-${squatted.id}`, Email: squatted.email, EmailVerified: true, Username: "Owner" },
			"Europe/London",
			true,
		);

		expect(outcome).toEqual({ Status: "unverified_account" });
		const [row] = await getDb().select().from(users).where(eq(users.id, squatted.id));
		expect(row).toMatchObject({ google_id: null, password: "squatter-hash", email_verified: false });
	});

	it("refuses to attach Apple to an account whose address is unverified", async () => {
		const squatted = await createUser({ emailVerified: false });

		const outcome = await resolve("userService").findOrCreateAppleUser(
			{ AppleUserId: `a-${squatted.id}`, Email: squatted.email, EmailVerified: true, IsPrivateEmail: false },
			undefined,
			"Europe/London",
			true,
		);

		expect(outcome).toEqual({ Status: "unverified_account" });
		const [row] = await getDb().select().from(users).where(eq(users.id, squatted.id));
		expect(row!.apple_id).toBeNull();
	});

	it("does not attach Google when the address loses its verification between the lookup and the claim", async () => {
		const owner = await createUser({ emailVerified: true });
		const userRepository = resolve("userRepository");
		const lookup = userRepository.getUsersByEmailOrGoogleId.bind(userRepository);
		// A concurrent email change lands after the service has read the row.
		const spy = vi.spyOn(userRepository, "getUsersByEmailOrGoogleId").mockImplementationOnce(async (...args) => {
			const rows = await lookup(...args);
			await getDb().update(users).set({ email_verified: false }).where(eq(users.id, owner.id));
			return rows;
		});

		try {
			const outcome = await resolve("userService").findOrCreateGoogleUser(
				{ GoogleUserId: `g-${owner.id}`, Email: owner.email, EmailVerified: true, Username: "Owner" },
				"Europe/London",
				false,
			);

			expect(outcome).toEqual({ Status: "identity_conflict" });
		} finally {
			spy.mockRestore();
		}
		const [row] = await getDb().select().from(users).where(eq(users.id, owner.id));
		expect(row!.google_id).toBeNull();
	});

	it("does not attach Apple when the address changes between the lookup and the claim", async () => {
		const owner = await createUser({ emailVerified: true });
		const userRepository = resolve("userRepository");
		const lookup = userRepository.getUsersByEmailOrAppleId.bind(userRepository);
		const spy = vi.spyOn(userRepository, "getUsersByEmailOrAppleId").mockImplementationOnce(async (...args) => {
			const rows = await lookup(...args);
			await getDb().update(users).set({ email: `moved-${owner.email}` }).where(eq(users.id, owner.id));
			return rows;
		});

		try {
			const outcome = await resolve("userService").findOrCreateAppleUser(
				{ AppleUserId: `a-${owner.id}`, Email: owner.email, EmailVerified: true, IsPrivateEmail: false },
				undefined,
				"Europe/London",
				false,
			);

			expect(outcome).toEqual({ Status: "identity_conflict" });
		} finally {
			spy.mockRestore();
		}
		const [row] = await getDb().select().from(users).where(eq(users.id, owner.id));
		expect(row!.apple_id).toBeNull();
	});

	it("still links Google to an account whose address is verified", async () => {
		const owner = await createUser({ emailVerified: true });

		const outcome = await resolve("userService").findOrCreateGoogleUser(
			{ GoogleUserId: `g-${owner.id}`, Email: owner.email, EmailVerified: true, Username: "Owner" },
			"Europe/London",
			false,
		);

		expect(outcome).toMatchObject({ Status: "ok", UserId: owner.id });
		const [row] = await getDb().select().from(users).where(eq(users.id, owner.id));
		expect(row!.google_id).toBe(`g-${owner.id}`);
	});
});

/**
 * Unlinking an OAuth provider must never leave an account with zero sign-in
 * methods (#298, ACC-15). When Google and Apple are both unlinked at the same
 * instant on a passwordless account, PostgreSQL serializes the two conditional
 * UPDATEs on the user row so exactly one succeeds and the other sees the
 * remaining provider gone.
 */
describe("concurrent provider unlinks keep at least one sign-in method (ACC-15)", () => {
	it("lets only one unlink win when Google and Apple are unlinked concurrently on a passwordless account", async () => {
		const userService = resolve("userService");

		// Repeat across several fresh accounts so both commit orderings get exercised.
		for (let round = 0; round < 6; round++) {
			const account = await createUser({ password: null });
			await getDb()
				.update(users)
				.set({ google_id: `g-race-${account.id}`, apple_id: `a-race-${account.id}` })
				.where(eq(users.id, account.id));

			const outcomes = await Promise.all([
				userService.unlinkGoogleAccount(account.id),
				userService.unlinkAppleAccount(account.id),
			]);

			expect(outcomes.sort()).toEqual(["only_method", "unlinked"]);

			const [row] = await getDb().select().from(users).where(eq(users.id, account.id));
			const remainingProviders = [row!.google_id, row!.apple_id].filter((id) => id != null);
			expect(remainingProviders).toHaveLength(1);
			expect(row!.password).toBeNull();
		}
	});

	it("allows unlinking both Google and Apple concurrently when a password is set", async () => {
		const userService = resolve("userService");
		const account = await createUser({ password: "hashed-password" });
		await getDb()
			.update(users)
			.set({ google_id: `g-pw-${account.id}`, apple_id: `a-pw-${account.id}` })
			.where(eq(users.id, account.id));

		const outcomes = await Promise.all([
			userService.unlinkGoogleAccount(account.id),
			userService.unlinkAppleAccount(account.id),
		]);

		expect(outcomes).toEqual(["unlinked", "unlinked"]);
		const [row] = await getDb().select().from(users).where(eq(users.id, account.id));
		expect(row!.google_id).toBeNull();
		expect(row!.apple_id).toBeNull();
		expect(row!.password).toBe("hashed-password");
	});

	it("handles duplicate concurrent unlinks of the same provider idempotently", async () => {
		const userService = resolve("userService");
		const account = await createUser({ password: "hashed-password" });
		await getDb()
			.update(users)
			.set({ google_id: `g-dup-${account.id}` })
			.where(eq(users.id, account.id));

		const outcomes = await Promise.all([
			userService.unlinkGoogleAccount(account.id),
			userService.unlinkGoogleAccount(account.id),
		]);

		expect(outcomes.sort()).toEqual(["already_unlinked", "unlinked"]);
		const [row] = await getDb().select().from(users).where(eq(users.id, account.id));
		expect(row!.google_id).toBeNull();
	});
});
