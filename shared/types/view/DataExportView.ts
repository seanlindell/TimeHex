import type { ClockFormat } from "../../utils/clockFormat";
import type { DayCompletionStyle } from "../../utils/dayCompletionStyle";
import type { GoalRange } from "../repository/GoalRange";
import type { DashboardWidgetConfig } from "../../widgets/config";
import type { TriggerDefinition } from "../../triggers/definition";

/**
 * Everything an account owns, as `GET /api/export/json` hands it back (#138).
 *
 * Ids are the database's own, so the cross-references inside the document
 * (`Entry.BucketId`, `Entry.TagIds`, `Goal.BucketIds`) resolve within it.
 * Times are Unix timestamps in seconds, the unit the rest of the API uses;
 * goal minimums and maximums are durations in seconds.
 */
export type DataExportView = {
    /** Bumped when a field changes meaning or is removed; additions keep it. */
    FormatVersion: 1;
    /** When the export was taken, Unix seconds. */
    ExportedAt: number;
    Settings: DataExportSettingsView | null;
    /**
     * Every recorded time zone change, oldest first. The same list as
     * `Settings.TimezoneHistory`, kept here too so it survives an account
     * with no settings row (#289).
     */
    TimezoneHistory: DataExportTimezoneChangeView[];
    Buckets: DataExportBucketView[];
    Tags: DataExportTagView[];
    Entries: DataExportEntryView[];
    Goals: DataExportGoalView[];
    /** The dashboard layout, in display order. */
    DashboardWidgets: DataExportDashboardWidgetView[];
    /** The browser triggers the account syncs, in run order. Triggers kept in one browser are not on the server. */
    BrowserTriggers: DataExportBrowserTriggerView[];
};

export type DataExportBrowserTriggerView = {
    /** The trigger's UUID. */
    Id: string;
    Name: string;
    Enabled: boolean;
    Position: number;
    /** The rule, as `shared/triggers/definition.ts` describes it. */
    Definition: TriggerDefinition;
    /** Epoch milliseconds. */
    CreatedAt: number;
    /** Epoch milliseconds. */
    UpdatedAt: number;
};

export type DataExportDashboardWidgetView = {
    Id: number;
    /** The widget's kind, e.g. `time-activity-today`. */
    WidgetType: string;
    Position: number;
    /** The widget's own settings, or null for one that has none. */
    Config: DashboardWidgetConfig | null;
};

export type DataExportSettingsView = {
    /** IANA zone name, e.g. `America/New_York`. */
    Timezone: string | null;
    EntryFillType: "end_time" | "start_time" | "split_time";
    GoalPercentageCalculationType: "weight_per_goal" | "weight_per_minute";
    DayCompletionStyle: DayCompletionStyle;
    ForgottenTimerHours: number;
    ClockFormat: ClockFormat;
    /** Every recorded time zone change, oldest first. */
    TimezoneHistory: DataExportTimezoneChangeView[];
};

export type DataExportTimezoneChangeView = {
    Timezone: string | null;
    /** Unix seconds. */
    ChangedAt: number;
    ChangedBy: string;
};

export type DataExportBucketView = {
    Id: number;
    Name: string;
    Code: string;
    Color: string;
    /** Soft-deleted buckets are exported too, since entries still point at them. */
    Deleted: boolean;
};

export type DataExportTagView = {
    Id: number;
    Name: string;
    Code: string;
    Color: string;
};

export type DataExportEntryView = {
    Id: number;
    BucketId: number;
    /** Unix seconds. */
    StartTime: number;
    /** Unix seconds. */
    EndTime: number;
    Description: string | null;
    TagIds: number[];
};

export type DataExportGoalView = {
    Id: number;
    Name: string;
    Code: string;
    Color: string;
    Favorite: boolean;
    /** Decimal, as a string so no precision is lost. */
    Weight: string;
    BucketIds: number[];
    Ranges: DataExportGoalRangeView[];
    /** When the goal was live; an open period has a null `EndTime`. */
    Periods: DataExportGoalPeriodView[];
    Overrides: DataExportGoalOverrideView[];
};

export type DataExportGoalRangeView = {
    TimeType: GoalRange["time_type"];
    /** Seconds, or null for no minimum. */
    Minimum: number | null;
    /** Seconds, or null for no maximum. */
    Maximum: number | null;
};

export type DataExportGoalPeriodView = {
    /** Unix seconds. */
    StartTime: number;
    /** Unix seconds, or null while the goal is live. */
    EndTime: number | null;
};

export type DataExportGoalOverrideView = {
    Id: number;
    /** ISO date, `yyyy-MM-dd`. */
    Date: string;
    /** Seconds, or null for no minimum. */
    Minimum: number | null;
    /** Seconds, or null for no maximum. */
    Maximum: number | null;
    Reason: string;
};

