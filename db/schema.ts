import {
	bigint,
	boolean,
	integer,
	date,
	pgEnum,
	pgTable,
	varchar,
	decimal,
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

export const entryFillTypeEnum = pgEnum("entry_split_type", [
	"end_time",
	"start_time",
	"split_time",
]);

export const goalPercentageCalculationTypeEnum = pgEnum("percentage_calculation_type", [
	"weight_per_goal",
	"weight_per_minute"
]);

import { relations } from "drizzle-orm/relations";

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
	weight: decimal().notNull().default("1"),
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
	entry_fill_type: entryFillTypeEnum().notNull().default("end_time"),
	goal_percentage_calculation_type: goalPercentageCalculationTypeEnum().notNull().default("weight_per_goal"),
});

export const dayRecords = pgTable("day_records", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	user_id: integer()
		.references(() => users.id)
		.notNull(),
	date: date().notNull(),
	start_timezone_id: integer().notNull(),
	end_timezone_id: integer().notNull(),
	chached_percentage: integer().notNull(),
	last_updated: date().notNull(),
});

export const dayRecordGoalInstance = pgTable("day_record_goal_instances", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	day_record_id: integer()
		.references(() => dayRecords.id)
		.notNull(),
	time_goal_id: integer()
		.references(() => timeGoals.id)
		.notNull(),
	cached_percentage: integer().notNull(),
	time_goal_exception: boolean().notNull(),
	last_updated: date().notNull(),
});

// Relations (Copy Pasted from drizzle/relations)

export const timeFlowsRelations = relations(timeFlows, ({ one }) => ({
	user: one(users, {
		fields: [timeFlows.user_id],
		references: [users.id],
	}),
	timeBucket: one(timeBuckets, {
		fields: [timeFlows.time_bucket_id],
		references: [timeBuckets.id],
	}),
}));

export const usersRelations = relations(users, ({ many }) => ({
	timeFlows: many(timeFlows),
	timeBuckets: many(timeBuckets),
	timeEntries: many(timeEntries),
	settings: many(settings),
	timeGoals: many(timeGoals),
}));

export const timeBucketsRelations = relations(timeBuckets, ({ one, many }) => ({
	timeFlows: many(timeFlows),
	user: one(users, {
		fields: [timeBuckets.user_id],
		references: [users.id],
	}),
	timeEntries: many(timeEntries),
	timeGoalBuckets: many(timeGoalBuckets),
}));

export const timeGoalRangesRelations = relations(timeGoalRanges, ({ one }) => ({
	timeGoal: one(timeGoals, {
		fields: [timeGoalRanges.time_goal_id],
		references: [timeGoals.id],
	}),
}));

export const timeGoalsRelations = relations(timeGoals, ({ one, many }) => ({
	timeGoalRanges: many(timeGoalRanges),
	user: one(users, {
		fields: [timeGoals.user_id],
		references: [users.id],
	}),
	timeGoalBuckets: many(timeGoalBuckets),
}));

export const timeEntriesRelations = relations(timeEntries, ({ one }) => ({
	timeBucket: one(timeBuckets, {
		fields: [timeEntries.time_bucket_id],
		references: [timeBuckets.id],
	}),
	user: one(users, {
		fields: [timeEntries.user_id],
		references: [users.id],
	}),
}));

export const settingsRelations = relations(settings, ({ one }) => ({
	user: one(users, {
		fields: [settings.user_id],
		references: [users.id],
	}),
	timeZone: one(timeZones, {
		fields: [settings.timezone_id],
		references: [timeZones.id],
	}),
}));

export const timeZonesRelations = relations(timeZones, ({ many }) => ({
	settings: many(settings),
}));

export const timeGoalBucketsRelations = relations(
	timeGoalBuckets,
	({ one }) => ({
		timeGoal: one(timeGoals, {
			fields: [timeGoalBuckets.time_goal_id],
			references: [timeGoals.id],
		}),
		timeBucket: one(timeBuckets, {
			fields: [timeGoalBuckets.time_bucket_id],
			references: [timeBuckets.id],
		}),
	}),
);

export const dayRecordsRelations = relations(
	dayRecords, 
	({ one }) => ({
		user: one(users, {
			fields: [dayRecords.user_id],
			references: [users.id],
		}),
		startTimezone: one(timeZones, {
			fields: [dayRecords.start_timezone_id],
			references: [timeZones.id],
		}),
		endTimezone: one(timeZones, {
			fields: [dayRecords.end_timezone_id],
			references: [timeZones.id],
		})
	})
);

export const dayRecordGoalInstanceRelations = relations(
	dayRecordGoalInstance,
	({ one }) => ({
		dayRecord: one(dayRecords, {
			fields: [dayRecordGoalInstance.day_record_id],
			references: [dayRecords.id],
		}),
		timeGoal: one(timeGoals, {
			fields: [dayRecordGoalInstance.time_goal_id],
			references: [timeGoals.id],
		})
	}),
);
