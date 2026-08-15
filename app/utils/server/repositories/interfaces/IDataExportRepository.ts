import type { Bucket } from "~~/shared/types/repository/Bucket";
import type { Entry } from "~~/shared/types/repository/Entry";
import type { EntryTag } from "~~/shared/types/repository/EntryTag";
import type { Goal } from "~~/shared/types/repository/Goal";
import type { GoalBucket } from "~~/shared/types/repository/GoalBucket";
import type { GoalOverride } from "~~/shared/types/repository/GoalOverride";
import type { GoalPeriod } from "~~/shared/types/repository/GoalPeriod";
import type { GoalRange } from "~~/shared/types/repository/GoalRange";
import type { Settings } from "~~/shared/types/repository/Settings";
import type { Tag } from "~~/shared/types/repository/Tag";
import type { UserTimezoneHistory } from "~~/shared/types/repository/UserTimezoneHistory";

export type ExportSettingsRow = Settings & {
	timezone_name: string | null;
};

export type ExportTimezoneHistoryRow = UserTimezoneHistory & {
	timezone_name: string | null;
};

export interface IDataExportRepository {
	getEntries(userId: number): Promise<Entry[]>;
	getEntryTags(userId: number): Promise<EntryTag[]>;
	getBuckets(userId: number): Promise<Bucket[]>;
	getTags(userId: number): Promise<Tag[]>;
	getGoals(userId: number): Promise<Goal[]>;
	getGoalBuckets(userId: number): Promise<GoalBucket[]>;
	getGoalRanges(userId: number): Promise<GoalRange[]>;
	getGoalPeriods(userId: number): Promise<GoalPeriod[]>;
	getGoalOverrides(userId: number): Promise<GoalOverride[]>;
	getSettings(userId: number): Promise<ExportSettingsRow | null>;
	getTimezoneHistory(userId: number): Promise<ExportTimezoneHistoryRow[]>;
}
