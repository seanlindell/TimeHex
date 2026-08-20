import {
	bigint,
	boolean,
	integer,
	date,
	jsonb,
	pgEnum,
	pgTable,
	varchar,
	decimal,
	index,
	uniqueIndex,
	text,
} from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm/relations";
import type { DashboardWidgetConfig } from "~~/shared/widgets/config";

export const goalTimeTypeEnum = pgEnum("goal_time_type", [
	"all_days",
	"monday",
	"tuesday",
	"wednesday",
	"thursday",
	"friday",
	"saturday",
	"sunday",
	"weekdays",
	"weekends",
]);

export const entryFillTypeEnum = pgEnum("entry_split_type", [
	"end_time",
	"start_time",
	"split_time",
]);

export const goalPercentageCalculationTypeEnum = pgEnum("percentage_calculation_type", [
	"weight_per_goal",
	"weight_per_minute"
]);

export const apiKeyPermissionEnum = pgEnum("api_key_permission", ["read_only", "edit"]);

export const users = pgTable("users", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	username: varchar({ length: 255 }).notNull(),
	email: varchar({ length: 255 }).notNull().unique(),
	email_verified: boolean().notNull().default(false),
	password: varchar(),
	google_id: varchar(),
	// Apple's stable per-team user identifier (the identity token's `sub`).
	apple_id: varchar()
});

export const apiKeys = pgTable("api_keys", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	user_id: integer().references(() => users.id).notNull(),
	// SHA-256 hash (hex) of the API key. The plaintext key is shown to the
	// user once at creation and never stored.
	key_hash: varchar({ length: 255 }).notNull().unique(),
	name: varchar({ length: 255 }).notNull(),
	permission: apiKeyPermissionEnum().notNull().default("read_only"),
	created_at: bigint({ mode: "number" }).notNull(),
});

export const timeFlows = pgTable("time_flows", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	user_id: integer()
		.references(() => users.id)
		.notNull(),
	time_bucket_id: integer()
		.references(() => timeBuckets.id)
		.notNull(),
	description: varchar({ length: 255 }),
	start_time: bigint({ mode: "number" }).notNull(),
}, (table) => ({
	// A row exists here only while a flow is running, so "one row per user" is
	// the one-active-flow-per-user invariant. It used to be enforced only by a
	// read-then-write in FlowService, which concurrent transitions could
	// interleave: twelve simultaneous `POST /api/flow/new` calls once left five
	// running flows for one user. FlowService now serializes transitions on a
	// per-user advisory lock; this index is what makes the invariant true of
	// the data rather than of one code path, for every future writer.
	userIdUnique: uniqueIndex("time_flows_user_id_unique").on(table.user_id),
}));

export const timeBuckets = pgTable("time_buckets", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	name: varchar({ length: 255 }).notNull(),
	code: varchar({ length: 255 }).notNull(),
	color: varchar({ length: 16 }).notNull(),
	user_id: integer()
		.references(() => users.id)
		.notNull(),
	deleted: boolean().notNull().default(false)
});

export const timeEntries = pgTable("time_entries", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	time_bucket_id: integer()
		.references(() => timeBuckets.id)
		.notNull(),
	user_id: integer()
		.references(() => users.id)
		.notNull(),
	start_time: bigint({ mode: "number" }).notNull(),
	end_time: bigint({ mode: "number" }).notNull(),
	description: varchar({ length: 255 }),
}, (table) => ({
	// Nearly every read of this table is "one user's entries, by end time": the
	// per-day percentage ranges, the bucket totals, and the earliest-entry
	// lookup behind the calendar's first-entry cutoff. Postgres does not index
	// foreign keys on its own, so without this each of those is a sequential
	// scan of every user's entries.
	userIdEndTimeIdx: index("time_entries_user_id_end_time_idx").on(table.user_id, table.end_time),
}));

export const timeGoals = pgTable("time_goals", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	name: varchar({ length: 255 }).notNull(),
	code: varchar({ length: 255 }).notNull(),
	color: varchar({ length: 16 }).notNull(),
	user_id: integer()
		.references(() => users.id)
		.notNull(),
	favorite: boolean().notNull(),
	weight: decimal().notNull().default("1"),
	hash: text()
});

export const timeGoalBuckets = pgTable("time_goal_buckets", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	time_goal_id: integer()
		.references(() => timeGoals.id)
		.notNull(),
	time_bucket_id: integer()
		.references(() => timeBuckets.id)
		.notNull(),
});

export const timeGoalRanges = pgTable("time_goal_ranges", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	time_goal_id: integer()
		.references(() => timeGoals.id)
		.notNull(),
	minimum: bigint({ mode: "number" }),
	maximum: bigint({ mode: "number" }),
	time_type: goalTimeTypeEnum().notNull(),
});

export const timeGoalPeriods = pgTable("time_goal_periods", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	time_goal_id: integer()
		.references(() => timeGoals.id)
		.notNull(),
	user_id: integer()
		.references(() => users.id)
		.notNull(),
	start_time: bigint({ mode: "number" }).notNull(),
	end_time: bigint({ mode: "number" }) // null if the goal is currently active
});

// A one-off replacement for a goal's min/max window on a single day. When an
// override exists for (goal, date), it takes the place of the goal's
// time-range for that day in every percentage calculation.
export const timeGoalOverrides = pgTable("time_goal_overrides", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	time_goal_id: integer()
		.references(() => timeGoals.id)
		.notNull(),
	date: date().notNull(),
	minimum: bigint({ mode: "number" }),
	maximum: bigint({ mode: "number" }),
	reason: varchar({ length: 255 }).notNull(),
});

// The IANA zone reference table, seeded by migration. Names are unique: they are
// how the app looks a zone up (`getTimezoneByName`), so a duplicate would make
// the lookup ambiguous.
export const timeZones = pgTable("time_zones", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	name: varchar({ length: 255 }).notNull().unique(),
});

export const settings = pgTable("settings", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	user_id: integer()
		.references(() => users.id)
		.notNull(),
	timezone_id: integer()
		.references(() => timeZones.id)
		.notNull(),
	entry_fill_type: entryFillTypeEnum().notNull().default("end_time"),
	goal_percentage_calculation_type: goalPercentageCalculationTypeEnum().notNull().default("weight_per_goal"),
});

export const userTimezoneHistory = pgTable("user_timezone_history", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	user_id: integer()
		.references(() => users.id)
		.notNull(),
	timezone_id: integer()
		.references(() => timeZones.id)
		.notNull(),
	changed_at: bigint({ mode: "number" }).notNull(),
	changed_by: varchar({ length: 255 }).notNull(),
});

export const dayRecords = pgTable("day_records", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	user_id: integer()
		.references(() => users.id)
		.notNull(),
	date: date().notNull(),
	cached_percentage: decimal().notNull(),
	last_updated: date().notNull(),
});

export const dayRecordGoalInstances = pgTable("day_record_goal_instances", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	day_record_id: integer()
		.references(() => dayRecords.id)
		.notNull(),
	time_goal_id: integer()
		.references(() => timeGoals.id)
		.notNull(),
	last_updated: date().notNull(),
	duration: bigint({ mode: "number" }).notNull(),
	cached_time_minimum: bigint({ mode: "number" }),
	cached_time_maximum: bigint({ mode: "number" }),
});

export const emailVerificationTokens = pgTable("email_verification_tokens", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	user_id: integer()
		.references(() => users.id)
		.notNull(),
	sent_to: varchar({ length: 255 }).notNull(),
	token: varchar({ length: 255 }).notNull(),
	expires_at: bigint({ mode: "number" }).notNull(),
});

export const passwordResetTokens = pgTable("password_reset_tokens", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	user_id: integer()
		.references(() => users.id)
		.notNull(),
	token: varchar({ length: 255 }).notNull(),
	expires_at: bigint({ mode: "number" }).notNull(),
});

// Emailed confirmation codes that let OAuth-only accounts (no password to
// re-enter) confirm account deletion.
export const accountDeletionTokens = pgTable("account_deletion_tokens", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	user_id: integer()
		.references(() => users.id)
		.notNull(),
	token: varchar({ length: 255 }).notNull(),
	expires_at: bigint({ mode: "number" }).notNull(),
});

// Storage table for rate-limiter-flexible (RateLimiterPostgres). The library
// reads and writes this table directly, so it is NOT accessed through the
// repository/service layer and intentionally has no row/service model. The
// column shape must match what RateLimiterPostgres expects: key (PK), points,
// expire. We create it via this migration and pass `tableCreated: true` to the
// limiter so it never tries to create the table itself at runtime.
export const rateLimits = pgTable("rate_limits", {
	key: varchar({ length: 255 }).primaryKey(),
	points: integer().notNull().default(0),
	expire: bigint({ mode: "number" }),
});

export const tags = pgTable("tags", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	name: varchar({ length: 255 }).notNull(),
	code: varchar({ length: 255 }).notNull(),
	color: varchar({ length: 16 }).notNull(),
	user_id: integer()
		.references(() => users.id)
		.notNull(),
});

export const entryTags = pgTable("entry_tags", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	entry_id: integer()
		.references(() => timeEntries.id)
		.notNull(),
	tag_id: integer()
		.references(() => tags.id)
		.notNull(),
});

export const flowTags = pgTable("flow_tags", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	flow_id: integer()
		.references(() => timeFlows.id)
		.notNull(),
	tag_id: integer()
		.references(() => tags.id)
		.notNull(),
});

// One row per widget placed on a user's dashboard. `widget_type` is a key into
// the shared widget catalog (validated in the service, not a pg enum, so adding
// widget types needs no migration); `position` is the display order; `config`
// holds optional per-instance settings, typed via the shared config union.
export const dashboardWidgets = pgTable("dashboard_widgets", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	user_id: integer()
		.references(() => users.id)
		.notNull(),
	widget_type: varchar({ length: 255 }).notNull(),
	position: integer().notNull(),
	config: jsonb().$type<DashboardWidgetConfig>(),
});

// Relations (Copy Pasted from drizzle/relations)

export const timeGoalRangesRelations = relations(timeGoalRanges, ({one}) => ({
	timeGoal: one(timeGoals, {
		fields: [timeGoalRanges.time_goal_id],
		references: [timeGoals.id]
	}),
}));

export const timeGoalsRelations = relations(timeGoals, ({one, many}) => ({
	timeGoalRanges: many(timeGoalRanges),
	user: one(users, {
		fields: [timeGoals.user_id],
		references: [users.id]
	}),
	timeGoalBuckets: many(timeGoalBuckets),
	dayRecordGoalInstances: many(dayRecordGoalInstances),
	timeGoalPeriods: many(timeGoalPeriods),
	timeGoalOverrides: many(timeGoalOverrides),
}));

export const timeGoalOverridesRelations = relations(timeGoalOverrides, ({one}) => ({
	timeGoal: one(timeGoals, {
		fields: [timeGoalOverrides.time_goal_id],
		references: [timeGoals.id]
	}),
}));

export const dayRecordsRelations = relations(dayRecords, ({one, many}) => ({
	user: one(users, {
		fields: [dayRecords.user_id],
		references: [users.id]
	}),
	dayRecordGoalInstances: many(dayRecordGoalInstances),
}));

export const usersRelations = relations(users, ({many}) => ({
	dayRecords: many(dayRecords),
	timeGoals: many(timeGoals),
	timeEntries: many(timeEntries),
	timeFlows: many(timeFlows),
	timeBuckets: many(timeBuckets),
	settings: many(settings),
	timeGoalPeriods: many(timeGoalPeriods),
	userTimezoneHistories: many(userTimezoneHistory),
	apiKeys: many(apiKeys),
	dashboardWidgets: many(dashboardWidgets),
}));

export const dashboardWidgetsRelations = relations(dashboardWidgets, ({ one }) => ({
	user: one(users, {
		fields: [dashboardWidgets.user_id],
		references: [users.id],
	}),
}));

export const apiKeysRelations = relations(apiKeys, ({one}) => ({
	user: one(users, {
		fields: [apiKeys.user_id],
		references: [users.id]
	}),
}));

export const timeEntriesRelations = relations(timeEntries, ({one}) => ({
	timeBucket: one(timeBuckets, {
		fields: [timeEntries.time_bucket_id],
		references: [timeBuckets.id]
	}),
	user: one(users, {
		fields: [timeEntries.user_id],
		references: [users.id]
	}),
}));

export const timeBucketsRelations = relations(timeBuckets, ({one, many}) => ({
	timeEntries: many(timeEntries),
	timeFlows: many(timeFlows),
	user: one(users, {
		fields: [timeBuckets.user_id],
		references: [users.id]
	}),
	timeGoalBuckets: many(timeGoalBuckets),
}));

export const timeFlowsRelations = relations(timeFlows, ({one}) => ({
	user: one(users, {
		fields: [timeFlows.user_id],
		references: [users.id]
	}),
	timeBucket: one(timeBuckets, {
		fields: [timeFlows.time_bucket_id],
		references: [timeBuckets.id]
	}),
}));

export const timeGoalBucketsRelations = relations(timeGoalBuckets, ({one}) => ({
	timeGoal: one(timeGoals, {
		fields: [timeGoalBuckets.time_goal_id],
		references: [timeGoals.id]
	}),
	timeBucket: one(timeBuckets, {
		fields: [timeGoalBuckets.time_bucket_id],
		references: [timeBuckets.id]
	}),
}));

export const settingsRelations = relations(settings, ({one}) => ({
	user: one(users, {
		fields: [settings.user_id],
		references: [users.id]
	}),
	timeZone: one(timeZones, {
		fields: [settings.timezone_id],
		references: [timeZones.id]
	}),
}));

export const timeZonesRelations = relations(timeZones, ({many}) => ({
	settings: many(settings),
	userTimezoneHistories: many(userTimezoneHistory),
}));

export const dayRecordGoalInstancesRelations = relations(dayRecordGoalInstances, ({one}) => ({
	dayRecord: one(dayRecords, {
		fields: [dayRecordGoalInstances.day_record_id],
		references: [dayRecords.id]
	}),
	timeGoal: one(timeGoals, {
		fields: [dayRecordGoalInstances.time_goal_id],
		references: [timeGoals.id]
	}),
}));

export const timeGoalPeriodsRelations = relations(timeGoalPeriods, ({one}) => ({
	timeGoal: one(timeGoals, {
		fields: [timeGoalPeriods.time_goal_id],
		references: [timeGoals.id]
	}),
	user: one(users, {
		fields: [timeGoalPeriods.user_id],
		references: [users.id]
	}),
}));

export const userTimezoneHistoryRelations = relations(userTimezoneHistory, ({one}) => ({
	user: one(users, {
		fields: [userTimezoneHistory.user_id],
		references: [users.id]
	}),
	timeZone: one(timeZones, {
		fields: [userTimezoneHistory.timezone_id],
		references: [timeZones.id]
	}),
}));

export const emailVerificationTokensRelations = relations(emailVerificationTokens, ({one}) => ({
	user: one(users, {
		fields: [emailVerificationTokens.user_id],
		references: [users.id]
	}),
}));

export const passwordResetTokensRelations = relations(passwordResetTokens, ({one}) => ({
	user: one(users, {
		fields: [passwordResetTokens.user_id],
		references: [users.id]
	}),
}));

export const accountDeletionTokensRelations = relations(accountDeletionTokens, ({one}) => ({
	user: one(users, {
		fields: [accountDeletionTokens.user_id],
		references: [users.id]
	}),
}));

export const tagsRelations = relations(tags, ({one}) => ({
	user: one(users, {
		fields: [tags.user_id],
		references: [users.id]
	}),
}));

export const entryTagsRelations = relations(entryTags, ({one}) => ({
	entry: one(timeEntries, {
		fields: [entryTags.entry_id],
		references: [timeEntries.id]
	}),
	tag: one(tags, {
		fields: [entryTags.tag_id],
		references: [tags.id]
	}),
}));

export const flowTagsRelations = relations(flowTags, ({one}) => ({
	flow: one(timeFlows, {
		fields: [flowTags.flow_id],
		references: [timeFlows.id]
	}),
	tag: one(tags, {
		fields: [flowTags.tag_id],
		references: [tags.id]
	}),
}));