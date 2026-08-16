import type { Settings } from "../repository/Settings";
import type { GoalRange } from "../repository/GoalRange";

export type DataExportEntryView = {
	Id: number;
	TimeBucketId: number;
	StartTime: number;
	EndTime: number;
	Description: string | null;
	TagIds: number[];
};

export type DataExportBucketView = {
	Id: number;
	Name: string;
	Code: string;
	Color: string;
	Deleted: boolean;
};

export type DataExportTagView = {
	Id: number;
	Name: string;
	Code: string;
	Color: string;
};

export type DataExportGoalRangeView = {
	Id: number;
	Minimum: number | null;
	Maximum: number | null;
	TimeType: GoalRange["time_type"];
};

export type DataExportGoalPeriodView = {
	Id: number;
	StartTime: number;
	EndTime: number | null;
};

export type DataExportGoalOverrideView = {
	Id: number;
	Date: string;
	Minimum: number | null;
	Maximum: number | null;
	Reason: string;
};

export type DataExportGoalView = {
	Id: number;
	Name: string;
	Code: string;
	Color: string;
	Favorite: boolean;
	Weight: string;
	Hash: string | null;
	BucketIds: number[];
	Ranges: DataExportGoalRangeView[];
	Periods: DataExportGoalPeriodView[];
	Overrides: DataExportGoalOverrideView[];
};

export type DataExportSettingsView = {
	Username: string;
	Email: string;
	EmailVerified: boolean;
	TimezoneId: number;
	Timezone: string;
	EntryFillType: Settings["entry_fill_type"];
	GoalPercentageCalculationType: Settings["goal_percentage_calculation_type"];
};

export type DataExportTimezoneHistoryView = {
	Id: number;
	TimezoneId: number;
	Timezone: string;
	ChangedAt: number;
	ChangedBy: string;
};

export type DataExportView = {
	ExportedAt: string;
	TimeEntries: DataExportEntryView[];
	Buckets: DataExportBucketView[];
	Tags: DataExportTagView[];
	Goals: DataExportGoalView[];
	Settings: DataExportSettingsView | null;
	TimezoneHistory: DataExportTimezoneHistoryView[];
};
