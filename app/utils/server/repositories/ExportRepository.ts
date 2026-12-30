import { asc, eq } from "drizzle-orm";
import { getDb } from "~~/shared/db";
import {
    browserTriggers,
    dashboardWidgets,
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
    IExportRepository,
} from "./interfaces/IExportRepository";
import type { Bucket } from "~~/shared/types/repository/Bucket";
import type { DashboardWidget } from "~~/shared/types/repository/DashboardWidget";
import type { BrowserTrigger } from "~~/shared/types/repository/BrowserTrigger";
import type { Entry } from "~~/shared/types/repository/Entry";
import type { EntryTag } from "~~/shared/types/repository/EntryTag";
import type { Goal } from "~~/shared/types/repository/Goal";
import type { GoalBucket } from "~~/shared/types/repository/GoalBucket";
import type { GoalOverride } from "~~/shared/types/repository/GoalOverride";
import type { GoalPeriod } from "~~/shared/types/repository/GoalPeriod";
import type { GoalRange } from "~~/shared/types/repository/GoalRange";
import type { Tag } from "~~/shared/types/repository/Tag";

export class ExportRepository implements IExportRepository {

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

    async getSettings(userId: number): Promise<ExportSettingsRow | null> {
        const result = await getDb()
            .select({
                timezone_name: timeZones.name,
                entry_fill_type: settings.entry_fill_type,
                goal_percentage_calculation_type: settings.goal_percentage_calculation_type,
                day_completion_style: settings.day_completion_style,
                forgotten_timer_hours: settings.forgotten_timer_hours,
                clock_format: settings.clock_format,
            })
            .from(settings)
            .leftJoin(timeZones, eq(settings.timezone_id, timeZones.id))
            .where(eq(settings.user_id, userId))
            .orderBy(asc(settings.id))
            .limit(1);

        return result[0] ?? null;
    }

    async getTimezoneHistory(userId: number): Promise<ExportTimezoneHistoryRow[]> {
        return await getDb()
            .select({
                timezone_name: timeZones.name,
                changed_at: userTimezoneHistory.changed_at,
                changed_by: userTimezoneHistory.changed_by,
            })
            .from(userTimezoneHistory)
            .leftJoin(timeZones, eq(userTimezoneHistory.timezone_id, timeZones.id))
            .where(eq(userTimezoneHistory.user_id, userId))
            .orderBy(asc(userTimezoneHistory.changed_at), asc(userTimezoneHistory.id));
    }

    async getDashboardWidgets(userId: number): Promise<DashboardWidget[]> {
        return await getDb()
            .select()
            .from(dashboardWidgets)
            .where(eq(dashboardWidgets.user_id, userId))
            .orderBy(asc(dashboardWidgets.position), asc(dashboardWidgets.id));
    }

    async getBrowserTriggers(userId: number): Promise<BrowserTrigger[]> {
        return await getDb()
            .select()
            .from(browserTriggers)
            .where(eq(browserTriggers.user_id, userId))
            .orderBy(asc(browserTriggers.position), asc(browserTriggers.id));
    }
}
