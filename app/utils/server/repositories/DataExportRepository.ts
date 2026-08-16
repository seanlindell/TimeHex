import { asc, eq } from "drizzle-orm";
import { getDb } from "~~/shared/db";
import {
	entryTags,
	settings,
	tags,
	timeBuckets,
	timeEntries,
	timeGoalBuckets,
	timeGoalOverrides,
	timeGoalPeriods,
	timeGoalRanges,
	timeGoals,
	timeZones,
	users,
	userTimezoneHistory,
} from "~~/shared/db/schema";
import type {
	DataExportSettingsRow,
	DataExportTimezoneHistoryRow,
	IDataExportRepository,
} from "./interfaces/IDataExportRepository";
import type { Bucket } from "~~/shared/types/repository/Bucket";
import type { Entry } from "~~/shared/types/repository/Entry";
import type { EntryTag } from "~~/shared/types/repository/EntryTag";
import type { Goal } from "~~/shared/types/repository/Goal";
import type { GoalBucket } from "~~/shared/types/repository/GoalBucket";
import type { GoalOverride } from "~~/shared/types/repository/GoalOverride";
import type { GoalPeriod } from "~~/shared/types/repository/GoalPeriod";
import type { GoalRange } from "~~/shared/types/repository/GoalRange";
import type { Tag } from "~~/shared/types/repository/Tag";

export class DataExportRepository implements IDataExportRepository {
	async getEntries(userId: number): Promise<Entry[]> {
		return await getDb()
			.select()
			.from(timeEntries)
			.where(eq(timeEntries.user_id, userId))
			.orderBy(asc(timeEntries.start_time), asc(timeEntries.id));
	}

	async getEntryTags(userId: number): Promise<EntryTag[]> {
		return await getDb()
			.select({
				id: entryTags.id,
				entry_id: entryTags.entry_id,
				tag_id: entryTags.tag_id,
			})
			.from(entryTags)
			.innerJoin(timeEntries, eq(entryTags.entry_id, timeEntries.id))
			.where(eq(timeEntries.user_id, userId))
			.orderBy(asc(entryTags.entry_id), asc(entryTags.tag_id));
	}

	async getBuckets(userId: number): Promise<Bucket[]> {
		return await getDb()
			.select()
			.from(timeBuckets)
			.where(eq(timeBuckets.user_id, userId))
			.orderBy(asc(timeBuckets.id));
	}

	async getTags(userId: number): Promise<Tag[]> {
		return await getDb()
			.select()
			.from(tags)
			.where(eq(tags.user_id, userId))
			.orderBy(asc(tags.id));
	}

	async getGoals(userId: number): Promise<Goal[]> {
		return await getDb()
			.select()
			.from(timeGoals)
			.where(eq(timeGoals.user_id, userId))
			.orderBy(asc(timeGoals.id));
	}

	async getGoalBuckets(userId: number): Promise<GoalBucket[]> {
		return await getDb()
			.select({
				id: timeGoalBuckets.id,
				time_goal_id: timeGoalBuckets.time_goal_id,
				time_bucket_id: timeGoalBuckets.time_bucket_id,
			})
			.from(timeGoalBuckets)
			.innerJoin(timeGoals, eq(timeGoalBuckets.time_goal_id, timeGoals.id))
			.where(eq(timeGoals.user_id, userId))
			.orderBy(asc(timeGoalBuckets.time_goal_id), asc(timeGoalBuckets.time_bucket_id));
	}

	async getGoalRanges(userId: number): Promise<GoalRange[]> {
		return await getDb()
			.select({
				id: timeGoalRanges.id,
				time_goal_id: timeGoalRanges.time_goal_id,
				minimum: timeGoalRanges.minimum,
				maximum: timeGoalRanges.maximum,
				time_type: timeGoalRanges.time_type,
			})
			.from(timeGoalRanges)
			.innerJoin(timeGoals, eq(timeGoalRanges.time_goal_id, timeGoals.id))
			.where(eq(timeGoals.user_id, userId))
			.orderBy(asc(timeGoalRanges.time_goal_id), asc(timeGoalRanges.id));
	}

	async getGoalPeriods(userId: number): Promise<GoalPeriod[]> {
		return await getDb()
			.select({
				id: timeGoalPeriods.id,
				time_goal_id: timeGoalPeriods.time_goal_id,
				user_id: timeGoalPeriods.user_id,
				start_time: timeGoalPeriods.start_time,
				end_time: timeGoalPeriods.end_time,
			})
			.from(timeGoalPeriods)
			.innerJoin(timeGoals, eq(timeGoalPeriods.time_goal_id, timeGoals.id))
			.where(eq(timeGoals.user_id, userId))
			.orderBy(asc(timeGoalPeriods.time_goal_id), asc(timeGoalPeriods.start_time), asc(timeGoalPeriods.id));
	}

	async getGoalOverrides(userId: number): Promise<GoalOverride[]> {
		return await getDb()
			.select({
				id: timeGoalOverrides.id,
				time_goal_id: timeGoalOverrides.time_goal_id,
				date: timeGoalOverrides.date,
				minimum: timeGoalOverrides.minimum,
				maximum: timeGoalOverrides.maximum,
				reason: timeGoalOverrides.reason,
			})
			.from(timeGoalOverrides)
			.innerJoin(timeGoals, eq(timeGoalOverrides.time_goal_id, timeGoals.id))
			.where(eq(timeGoals.user_id, userId))
			.orderBy(asc(timeGoalOverrides.time_goal_id), asc(timeGoalOverrides.date), asc(timeGoalOverrides.id));
	}

	async getSettings(userId: number): Promise<DataExportSettingsRow | null> {
		const rows = await getDb()
			.select({
				username: users.username,
				email: users.email,
				email_verified: users.email_verified,
				timezone_id: settings.timezone_id,
				timezone_name: timeZones.name,
				entry_fill_type: settings.entry_fill_type,
				goal_percentage_calculation_type: settings.goal_percentage_calculation_type,
			})
			.from(settings)
			.innerJoin(users, eq(settings.user_id, users.id))
			.innerJoin(timeZones, eq(settings.timezone_id, timeZones.id))
			.where(eq(settings.user_id, userId));

		return rows[0] ?? null;
	}

	async getTimezoneHistory(userId: number): Promise<DataExportTimezoneHistoryRow[]> {
		return await getDb()
			.select({
				id: userTimezoneHistory.id,
				timezone_id: userTimezoneHistory.timezone_id,
				timezone_name: timeZones.name,
				changed_at: userTimezoneHistory.changed_at,
				changed_by: userTimezoneHistory.changed_by,
			})
			.from(userTimezoneHistory)
			.innerJoin(timeZones, eq(userTimezoneHistory.timezone_id, timeZones.id))
			.where(eq(userTimezoneHistory.user_id, userId))
			.orderBy(asc(userTimezoneHistory.changed_at), asc(userTimezoneHistory.id));
	}
}
