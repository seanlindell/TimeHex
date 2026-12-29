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
import type { Settings } from "~~/shared/types/repository/Settings";
import type { Tag } from "~~/shared/types/repository/Tag";

/** A user's settings row with its time zone resolved to a name. */
export type ExportSettingsRow = Pick<
    Settings,
    "entry_fill_type" | "goal_percentage_calculation_type" | "day_completion_style" | "forgotten_timer_hours" | "clock_format"
> & {
    timezone_name: string | null;
};

/** One recorded time zone change, with the zone resolved to a name. */
export type ExportTimezoneHistoryRow = {
    timezone_name: string | null;
    changed_at: number;
    changed_by: string;
};

/**
 * Whole-account reads for the data export (#138). Every method returns all of
 * one account's rows of one table — the full history, deleted buckets
 * included — in a stable order, so two exports of unchanged data are
 * identical. Rows reached through a parent (entry tags, goal children) are
 * scoped through that parent's owner, the same way the other goal reads are.
 */
export interface IExportRepository {
    /** Every bucket, soft-deleted ones included, by id. */
    getBuckets(userId: number): Promise<Bucket[]>;
    /** Every tag, by id. */
    getTags(userId: number): Promise<Tag[]>;
    /** Every finished entry, by start time then id. */
    getEntries(userId: number): Promise<Entry[]>;
    /** Every entry-tag link on the user's entries, by entry id then tag id. */
    getEntryTags(userId: number): Promise<EntryTag[]>;
    /** Every goal, ended ones included, by id. */
    getGoals(userId: number): Promise<Goal[]>;
    /** Every goal-bucket link on the user's goals, by goal id then bucket id. */
    getGoalBuckets(userId: number): Promise<GoalBucket[]>;
    /** Every day-type range on the user's goals, by goal id then id. */
    getGoalRanges(userId: number): Promise<GoalRange[]>;
    /** Every active period of the user's goals, by goal id then start time. */
    getGoalPeriods(userId: number): Promise<GoalPeriod[]>;
    /** Every one-day override on the user's goals, by goal id then date. */
    getGoalOverrides(userId: number): Promise<GoalOverride[]>;
    /** The settings row, or null for an account that has none. */
    getSettings(userId: number): Promise<ExportSettingsRow | null>;
    /** Every recorded time zone change, oldest first. */
    getTimezoneHistory(userId: number): Promise<ExportTimezoneHistoryRow[]>;
    /** Every dashboard widget, by position then id. */
    getDashboardWidgets(userId: number): Promise<DashboardWidget[]>;
    /** Every synced browser trigger, by position then id. */
    getBrowserTriggers(userId: number): Promise<BrowserTrigger[]>;
}
