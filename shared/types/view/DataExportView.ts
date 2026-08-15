import type { GoalRange } from "~~/shared/types/repository/GoalRange";
import type { Settings } from "~~/shared/types/repository/Settings";

export type DataExportFormat = "json" | "csv";

export type DataExportView = {
	ExportedAt: string;
	Entries: Array<{
		Id: number;
		BucketId: number;
		StartTime: number;
		EndTime: number;
		Description: string | null;
		TagIds: number[];
	}>;
	Buckets: Array<{
		Id: number;
		Name: string;
		Code: string;
		Color: string;
		Deleted: boolean;
	}>;
	Tags: Array<{
		Id: number;
		Name: string;
		Code: string;
		Color: string;
	}>;
	Goals: Array<{
		Id: number;
		Name: string;
		Code: string;
		Color: string;
		Favorite: boolean;
		Weight: string;
		Hash: string | null;
		BucketIds: number[];
		Ranges: Array<{
			Id: number;
			Minimum: number | null;
			Maximum: number | null;
			TimeType: GoalRange["time_type"];
		}>;
		Periods: Array<{
			Id: number;
			StartTime: number;
			EndTime: number | null;
		}>;
		Overrides: Array<{
			Id: number;
			Date: string;
			Minimum: number | null;
			Maximum: number | null;
			Reason: string;
		}>;
	}>;
	Settings: {
		TimezoneId: number;
		TimezoneName: string | null;
		EntryFillType: Settings["entry_fill_type"];
		GoalPercentageCalculationType: Settings["goal_percentage_calculation_type"];
		TimezoneHistory: Array<{
			TimezoneId: number;
			TimezoneName: string | null;
			ChangedAt: number;
			ChangedBy: string;
		}>;
	} | null;
};

export type DataExportFile = {
	Content: string;
	ContentType: "application/json; charset=utf-8" | "text/csv; charset=utf-8";
	FileName: string;
};
