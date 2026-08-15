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
	userTimezoneHistory,
} from "~~/shared/db/schema";
import type {
	ExportSettingsRow,
	ExportTimezoneHistoryRow,
	IDataExportRepository,
} from "./interfaces/IDataExportRepository";

export class DataExportRepository implements IDataExportRepository {
	async getEntries(userId: number) {
		return await getDb()
			.select()
			.from(timeEntries)
			.where(eq(timeEntries.user_id, userId))
			.orderBy(asc(timeEntries.id));
	}

	async getEntryTags(userId: number) {
		return await getDb()
			.select({
				id: entryTags.id,
				entry_id: entryTags.entry_id,
				tag_id: entryTags.tag_id,
			})
			.from(entryTags)
			.innerJoin(timeEntries, eq(entryTags.entry_id, timeEntries.id))
			.where(eq(timeEntries.user_id, userId))
			.orderBy(asc(entryTags.id));
	}

	async getBuckets(userId: number) {
		return await getDb()
			.select()
			.from(timeBuckets)
			.where(eq(timeBuckets.user_id, userId))
			.orderBy(asc(timeBuckets.id));
	}

	async getTags(userId: number) {
		return await getDb()
			.select()
			.from(tags)
			.where(eq(tags.user_id, userId))
			.orderBy(asc(tags.id));
	}

	async getGoals(userId: number) {
		return await getDb()
			.select()
			.from(timeGoals)
			.where(eq(timeGoals.user_id, userId))
			.orderBy(asc(timeGoals.id));
	}

	async getGoalBuckets(userId: number) {
		return await getDb()
			.select({
				id: timeGoalBuckets.id,
				time_goal_id: timeGoalBuckets.time_goal_id,
				time_bucket_id: timeGoalBuckets.time_bucket_id,
			})
			.from(timeGoalBuckets)
			.innerJoin(timeGoals, eq(timeGoalBuckets.time_goal_id, timeGoals.id))
			.where(eq(timeGoals.user_id, userId))
			.orderBy(asc(timeGoalBuckets.id));
	}

	async getGoalRanges(userId: number) {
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
			.orderBy(asc(timeGoalRanges.id));
	}

	async getGoalPeriods(userId: number) {
		return await getDb()
			.select()
			.from(timeGoalPeriods)
			.where(eq(timeGoalPeriods.user_id, userId))
			.orderBy(asc(timeGoalPeriods.id));
	}

	async getGoalOverrides(userId: number) {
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
			.orderBy(asc(timeGoalOverrides.id));
	}

	async getSettings(userId: number): Promise<ExportSettingsRow | null> {
		const rows = await getDb()
			.select({
				id: settings.id,
				user_id: settings.user_id,
				timezone_id: settings.timezone_id,
				timezone_name: timeZones.name,
				entry_fill_type: settings.entry_fill_type,
				goal_percentage_calculation_type:
					settings.goal_percentage_calculation_type,
			})
			.from(settings)
			.leftJoin(timeZones, eq(settings.timezone_id, timeZones.id))
			.where(eq(settings.user_id, userId));

		return rows[0] ?? null;
	}

	async getTimezoneHistory(
		userId: number,
	): Promise<ExportTimezoneHistoryRow[]> {
		return await getDb()
			.select({
				id: userTimezoneHistory.id,
				user_id: userTimezoneHistory.user_id,
				timezone_id: userTimezoneHistory.timezone_id,
				timezone_name: timeZones.name,
				changed_at: userTimezoneHistory.changed_at,
				changed_by: userTimezoneHistory.changed_by,
			})
			.from(userTimezoneHistory)
			.leftJoin(timeZones, eq(userTimezoneHistory.timezone_id, timeZones.id))
			.where(eq(userTimezoneHistory.user_id, userId))
			.orderBy(
				asc(userTimezoneHistory.changed_at),
				asc(userTimezoneHistory.id),
			);
	}
}
