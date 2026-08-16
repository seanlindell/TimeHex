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
	TimeType:
		| "all_days"
		| "monday"
		| "tuesday"
		| "wednesday"
		| "thursday"
		| "friday"
		| "saturday"
		| "sunday"
		| "weekdays"
		| "weekends";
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
	EntryFillType: "end_time" | "start_time" | "split_time";
	GoalPercentageCalculationType: "weight_per_goal" | "weight_per_minute";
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
