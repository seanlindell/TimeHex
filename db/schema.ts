import {
	bigint,
	boolean,
	integer,
	pgEnum,
	pgTable,
	varchar,
} from "drizzle-orm/pg-core";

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

export const users = pgTable("users", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	username: varchar({ length: 255 }).notNull(),
	email: varchar({ length: 255 }).notNull().unique(),
	password: varchar(),
	api_key: varchar().unique(),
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
});

export const timeBuckets = pgTable("time_buckets", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	name: varchar({ length: 255 }).notNull(),
	code: varchar({ length: 255 }).notNull(),
	color: varchar({ length: 16 }).notNull(),
	user_id: integer()
		.references(() => users.id)
		.notNull(),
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
});

export const timeGoals = pgTable("time_goals", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	name: varchar({ length: 255 }).notNull(),
	code: varchar({ length: 255 }).notNull(),
	color: varchar({ length: 16 }).notNull(),
	user_id: integer()
		.references(() => users.id)
		.notNull(),
	favorite: boolean().notNull(),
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

export const timeZones = pgTable("time_zones", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	name: varchar({ length: 255 }).notNull(),
});

export const settings = pgTable("settings", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	user_id: integer()
		.references(() => users.id)
		.notNull(),
	timezone_id: integer()
		.references(() => timeZones.id)
		.notNull(),
});
