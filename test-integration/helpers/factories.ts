import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { getDb } from "~~/shared/db";
import {
	apiKeys,
	browserTriggers,
	dashboardWidgets,
	dayRecordGoalInstances,
	dayRecords,
	settings,
	tags,
	timeBuckets,
	timeEntries,
	timeFlows,
	timeGoalBuckets,
	timeGoalOverrides,
	timeGoalPeriods,
	timeGoalRanges,
	timeGoals,
	timeZones,
	users,
} from "~~/shared/db/schema";
import { normalizeTriggerDefinition, type TriggerDefinition } from "~~/shared/triggers/definition";

/**
 * Rows for tests to work against.
 *
 * Everything the app stores hangs off a user, so a test isolates itself by
 * creating its own: two tests can run against the same database without seeing
 * each other's data, and no test has to clean up after itself for the next one
 * to be correct. That also means the ownership assertions are real — the "other
 * user" whose data must stay invisible is a genuinely separate account.
 *
 * These insert through Drizzle rather than through the repositories, so a test
 * of a repository is not set up by the thing it is testing.
 */

/** A user, with the settings row signup would have given them. */
export interface TestUser {
	id: number;
	username: string;
	email: string;
	timezoneId: number;
	timezoneName: string;
}

type EntryFillType = "end_time" | "start_time" | "split_time";
type PercentageCalculationType = "weight_per_goal" | "weight_per_minute";
type GoalTimeType = (typeof timeGoalRanges.$inferInsert)["time_type"];

/** Distinct enough that a parallel run, or a re-run against a kept database, cannot collide. */
function unique(prefix: string): string {
	return `${prefix}_${randomBytes(6).toString("hex")}`;
}

/** The id of a seeded IANA zone. Fails loudly rather than inventing one, since the seed is under test too. */
export async function timezoneIdFor(name: string): Promise<number> {
	const rows = await getDb().select().from(timeZones).where(eq(timeZones.name, name));

	if (rows.length === 0) {
		throw new Error(`The time_zones seed has no "${name}". Migration 0010 is what fills that table.`);
	}

	return rows[0]!.id;
}

export async function createUser(
	options: {
		timezone?: string;
		entryFillType?: EntryFillType;
		percentageCalculationType?: PercentageCalculationType;
		emailVerified?: boolean;
		password?: string | null;
		googleId?: string | null;
		appleId?: string | null;
	} = {},
): Promise<TestUser> {
	const username = unique("user");
	const email = `${username}@integration.test`;
	const timezoneName = options.timezone ?? "America/New_York";
	const timezoneId = await timezoneIdFor(timezoneName);

	const inserted = await getDb()
		.insert(users)
		.values({
			username,
			email,
			email_verified: options.emailVerified ?? true,
			password: options.password === undefined ? "not-a-real-hash" : options.password,
			google_id: options.googleId ?? null,
			apple_id: options.appleId ?? null,
		})
		.returning({ id: users.id });

	const id = inserted[0]!.id;

	await getDb().insert(settings).values({
		user_id: id,
		timezone_id: timezoneId,
		entry_fill_type: options.entryFillType ?? "end_time",
		goal_percentage_calculation_type: options.percentageCalculationType ?? "weight_per_goal",
	});

	return { id, username, email, timezoneId, timezoneName };
}

export async function createBucket(
	userId: number,
	options: { name?: string; code?: string; color?: string; deleted?: boolean } = {},
): Promise<number> {
	const name = options.name ?? unique("bucket");

	const inserted = await getDb()
		.insert(timeBuckets)
		.values({
			name,
			code: options.code ?? name.slice(0, 8),
			color: options.color ?? "#3366cc",
			user_id: userId,
			deleted: options.deleted ?? false,
		})
		.returning({ id: timeBuckets.id });

	return inserted[0]!.id;
}

export async function createTag(
	userId: number,
	options: { name?: string; code?: string; color?: string } = {},
): Promise<number> {
	const name = options.name ?? unique("tag");

	const inserted = await getDb()
		.insert(tags)
		.values({
			name,
			code: options.code ?? name.slice(0, 8),
			color: options.color ?? "#cc3366",
			user_id: userId,
		})
		.returning({ id: tags.id });

	return inserted[0]!.id;
}

export async function createEntry(
	userId: number,
	options: { bucketId: number; startTime: number; endTime: number; description?: string | null },
): Promise<number> {
	const inserted = await getDb()
		.insert(timeEntries)
		.values({
			user_id: userId,
			time_bucket_id: options.bucketId,
			start_time: options.startTime,
			end_time: options.endTime,
			description: options.description ?? null,
		})
		.returning({ id: timeEntries.id });

	return inserted[0]!.id;
}

export async function createFlow(
	userId: number,
	options: { bucketId: number; startTime: number; description?: string | null },
): Promise<number> {
	const inserted = await getDb()
		.insert(timeFlows)
		.values({
			user_id: userId,
			time_bucket_id: options.bucketId,
			start_time: options.startTime,
			description: options.description ?? null,
		})
		.returning({ id: timeFlows.id });

	return inserted[0]!.id;
}

/**
 * A goal with its bucket links, its day-type ranges and one open period — the
 * four tables `GoalService` writes together, so that percentage reads have
 * something whole to work from.
 */
export async function createGoal(
	userId: number,
	options: {
		bucketIds: number[];
		ranges?: { minimum: number | null; maximum: number | null; timeType?: GoalTimeType }[];
		name?: string;
		code?: string;
		color?: string;
		weight?: string;
		favorite?: boolean;
		periodStart?: number;
		periodEnd?: number | null;
	},
): Promise<number> {
	const name = options.name ?? unique("goal");

	const inserted = await getDb()
		.insert(timeGoals)
		.values({
			name,
			code: options.code ?? name.slice(0, 8),
			color: options.color ?? "#33cc66",
			user_id: userId,
			favorite: options.favorite ?? false,
			weight: options.weight ?? "1",
		})
		.returning({ id: timeGoals.id });

	const goalId = inserted[0]!.id;

	if (options.bucketIds.length > 0) {
		await getDb()
			.insert(timeGoalBuckets)
			.values(options.bucketIds.map((bucketId) => ({ time_goal_id: goalId, time_bucket_id: bucketId })));
	}

	const ranges = options.ranges ?? [{ minimum: 3600, maximum: null }];
	await getDb()
		.insert(timeGoalRanges)
		.values(
			ranges.map((range) => ({
				time_goal_id: goalId,
				minimum: range.minimum,
				maximum: range.maximum,
				time_type: range.timeType ?? ("all_days" as GoalTimeType),
			})),
		);

	await getDb()
		.insert(timeGoalPeriods)
		.values({
			time_goal_id: goalId,
			user_id: userId,
			start_time: options.periodStart ?? 0,
			end_time: options.periodEnd ?? null,
		});

	return goalId;
}

/** A goal override: the one-day replacement for a goal's min/max window. */
export async function createGoalOverride(
	goalId: number,
	options: { date: string; minimum?: number | null; maximum?: number | null; reason?: string },
): Promise<number> {
	const inserted = await getDb()
		.insert(timeGoalOverrides)
		.values({
			time_goal_id: goalId,
			date: options.date,
			minimum: options.minimum ?? null,
			maximum: options.maximum ?? null,
			reason: options.reason ?? "integration test",
		})
		.returning({ id: timeGoalOverrides.id });

	return inserted[0]!.id;
}

/** A cached day record, optionally with one goal instance under it. */
export async function createDayRecord(
	userId: number,
	options: { date: string; percentage?: string; goalId?: number; duration?: number },
): Promise<number> {
	const inserted = await getDb()
		.insert(dayRecords)
		.values({
			user_id: userId,
			date: options.date,
			cached_percentage: options.percentage ?? "50.00",
			last_updated: options.date,
		})
		.returning({ id: dayRecords.id });

	const dayRecordId = inserted[0]!.id;

	if (options.goalId != null) {
		await getDb()
			.insert(dayRecordGoalInstances)
			.values({
				day_record_id: dayRecordId,
				time_goal_id: options.goalId,
				last_updated: options.date,
				duration: options.duration ?? 0,
				cached_time_minimum: null,
				cached_time_maximum: null,
			});
	}

	return dayRecordId;
}

export async function createApiKey(userId: number, options: { name?: string } = {}): Promise<number> {
	const inserted = await getDb()
		.insert(apiKeys)
		.values({
			user_id: userId,
			key_hash: unique("hash"),
			name: options.name ?? unique("key"),
			permission: "read_only",
			created_at: Math.floor(Date.now() / 1000),
		})
		.returning({ id: apiKeys.id });

	return inserted[0]!.id;
}

export async function createDashboardWidget(userId: number, position = 0): Promise<number> {
	const inserted = await getDb()
		.insert(dashboardWidgets)
		.values({
			user_id: userId,
			widget_type: "current_flow",
			position,
			config: null,
		})
		.returning({ id: dashboardWidgets.id });

	return inserted[0]!.id;
}

/** A valid rule: open YouTube, start the timer on `bucketId`. */
export function triggerDefinition(bucketId = 1): TriggerDefinition {
	return normalizeTriggerDefinition({
		version: 1,
		event: "open",
		match: { include: [{ kind: "domain", value: "youtube.com" }] },
		actions: [{ type: "startTimer", bucketId }],
	});
}

export async function createBrowserTrigger(
	userId: number,
	options: { uuid?: string; name?: string; position?: number; definition?: unknown } = {},
): Promise<string> {
	const uuid = options.uuid ?? crypto.randomUUID();
	await getDb()
		.insert(browserTriggers)
		.values({
			user_id: userId,
			uuid,
			name: options.name ?? unique("trigger"),
			enabled: true,
			position: options.position ?? 0,
			definition: (options.definition ?? triggerDefinition()) as TriggerDefinition,
			created_at: Date.now(),
			updated_at: Date.now(),
		});

	return uuid;
}
