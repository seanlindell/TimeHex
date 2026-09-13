import { describe, it, expect } from "vitest";
import { eq, sql } from "drizzle-orm";
import { getDb } from "~~/shared/db";
import { accountDeletionTokens, emailVerificationTokens, passwordResetTokens, userTimezoneHistory, users } from "~~/shared/db/schema";
import { SignupsClosedError } from "~~/app/utils/server/services/interfaces/IUserService";
import { countRows, query } from "../helpers/database";
import { resolve } from "../helpers/container";
import {
	createApiKey,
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
async function createFullyPopulatedAccount(userOptions: Parameters<typeof createUser>[0] = {}): Promise<{
	user: TestUser;
	goalId: number;
	bucketId: number;
	entryId: number;
	dayRecordId: number;
}> {
	const user = await createUser(userOptions);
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

		expect(await userService.deleteAccount(user.id)).toBe(true);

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
 * The stale-unverified sweep, end to end.
 *
 * `UserService.purgeStaleUnverifiedAccounts` deletes accounts nobody asked it
 * to delete, so the two things worth proving against a real database are that
 * it clears an eligible account as completely as `deleteAccount` does — the
 * same twenty tables, in an order the foreign keys accept — and that it cannot
 * reach an account it must never touch.
 */
describe("UserService.purgeStaleUnverifiedAccounts", () => {
	const userService = resolve("userService");

	const DAY_MS = 24 * 60 * 60 * 1000;
	/** Old enough to be past any window these tests use. */
	const longAgo = () => Date.now() - 30 * DAY_MS;

	it("clears every table a stale unverified account owns", async () => {
		const { user } = await createFullyPopulatedAccount({
			emailVerified: false,
			verificationEmailSentAt: longAgo(),
		});

		const before = await remainingRowsByTable(user.id);
		expect(Object.entries(before).filter(([, count]) => count === 0)).toEqual([]);

		expect(await userService.purgeStaleUnverifiedAccounts()).toBeGreaterThanOrEqual(1);

		expect(await remainingRowsByTable(user.id)).toEqual(everyTable(0));
	});

	it("leaves verified, OAuth, never-mailed and freshly-mailed accounts untouched", async () => {
		// Every exemption in one sweep, each with rows in every table, so a
		// predicate that lost one of them fails here rather than in production.
		const verified = await createFullyPopulatedAccount({ emailVerified: true });
		const google = await createFullyPopulatedAccount({
			emailVerified: false,
			verificationEmailSentAt: longAgo(),
			googleId: `purge-g-${Date.now()}`,
		});
		const apple = await createFullyPopulatedAccount({
			emailVerified: false,
			verificationEmailSentAt: longAgo(),
			appleId: `purge-a-${Date.now()}`,
		});
		// Never sent a verification email: the instance had no email provider,
		// or the send failed. It never had a chance to verify, so no age makes
		// it eligible.
		const neverMailed = await createFullyPopulatedAccount({ emailVerified: false });
		const fresh = await createFullyPopulatedAccount({
			emailVerified: false,
			verificationEmailSentAt: Date.now(),
		});

		await userService.purgeStaleUnverifiedAccounts();

		for (const survivor of [verified, google, apple, neverMailed, fresh]) {
			const counts = await remainingRowsByTable(survivor.user.id);
			expect(Object.entries(counts).filter(([, count]) => count === 0)).toEqual([]);
		}
	});

	it("does not purge an established account that loses verification by changing its email", async () => {
		// The reason the window runs from the verification email and not from
		// signup. Changing your email clears `email_verified`
		// (SettingsService.updateUserSettings), so a long-established account
		// becomes unverified — and on a signup-anchored window it would already
		// be years past it, and the very next sweep would delete an active
		// account and everything in it.
		const established = await createFullyPopulatedAccount({ emailVerified: true });

		await resolve("settingsService").updateUserSettings(
			{
				id: established.user.id,
				username: established.user.username,
				email: established.user.email,
				emailVerified: true,
			},
			{
				username: established.user.username,
				email: `changed-${established.user.id}@integration.test`,
				timeZoneId: established.user.timezoneId,
				entryFillType: "end_time",
			},
		);

		// Unverified now, and with no verification email outstanding against the
		// new address, so nothing for the sweep to count.
		const [row] = await query<{ email_verified: boolean; verification_email_sent_at: string | null }>(
			sql`SELECT email_verified, verification_email_sent_at FROM users WHERE id = ${established.user.id}`,
		);
		expect(row!.email_verified).toBe(false);
		expect(row!.verification_email_sent_at).toBeNull();

		await userService.purgeStaleUnverifiedAccounts();

		const survivors = await remainingRowsByTable(established.user.id);
		expect(Object.entries(survivors).filter(([, count]) => count === 0)).toEqual([]);
	});

	it("does not delete an account that is inside the window it is given", async () => {
		// The window is the service's own, not the caller's idea of "old": a
		// one-day sweep must not reach an account that signed up an hour ago.
		const recent = await createFullyPopulatedAccount({
			emailVerified: false,
			verificationEmailSentAt: Date.now() - 60 * 60 * 1000,
		});

		await userService.purgeStaleUnverifiedAccounts(DAY_MS);

		expect(await countRows(sql`SELECT COUNT(*) AS count FROM users WHERE id = ${recent.user.id}`)).toBe(1);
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
