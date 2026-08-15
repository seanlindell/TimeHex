import type { IDataExportRepository } from "../repositories/interfaces/IDataExportRepository";
import type { ITransactionManager } from "../interfaces/ITransactionManager";
import type { IDataExportService } from "./interfaces/IDataExportService";
import type {
	DataExportFile,
	DataExportFormat,
	DataExportView,
} from "~~/shared/types/view/DataExportView";

type DataExportServiceDependencies = {
	dataExportRepository: IDataExportRepository;
	transactionManager: ITransactionManager;
};

function indexByGoalId<T extends { time_goal_id: number }>(
	rows: T[],
): Map<number, T[]> {
	const rowsByGoalId = new Map<number, T[]>();
	for (const row of rows) {
		const indexedRows = rowsByGoalId.get(row.time_goal_id);
		if (indexedRows === undefined) {
			rowsByGoalId.set(row.time_goal_id, [row]);
		} else {
			indexedRows.push(row);
		}
	}
	return rowsByGoalId;
}

const CSV_HEADERS = [
	"RecordType",
	"Id",
	"Name",
	"Code",
	"Color",
	"Deleted",
	"BucketId",
	"StartTime",
	"EndTime",
	"Description",
	"TagIds",
	"Favorite",
	"Weight",
	"Hash",
	"BucketIds",
	"Ranges",
	"Periods",
	"Overrides",
	"TimezoneId",
	"TimezoneName",
	"EntryFillType",
	"GoalPercentageCalculationType",
	"TimezoneHistory",
] as const;

export class DataExportService implements IDataExportService {
	private dataExportRepository: IDataExportRepository;
	private transactionManager: ITransactionManager;

	constructor({
		dataExportRepository,
		transactionManager,
	}: DataExportServiceDependencies) {
		this.dataExportRepository = dataExportRepository;
		this.transactionManager = transactionManager;
	}

	async exportData(
		userId: number,
		format: DataExportFormat,
	): Promise<DataExportFile> {
		const [
			entries,
			entryTags,
			buckets,
			tags,
			goals,
			goalBuckets,
			goalRanges,
			goalPeriods,
			goalOverrides,
			settings,
			timezoneHistory,
		] = await this.transactionManager.run(
			async () =>
				await Promise.all([
					this.dataExportRepository.getEntries(userId),
					this.dataExportRepository.getEntryTags(userId),
					this.dataExportRepository.getBuckets(userId),
					this.dataExportRepository.getTags(userId),
					this.dataExportRepository.getGoals(userId),
					this.dataExportRepository.getGoalBuckets(userId),
					this.dataExportRepository.getGoalRanges(userId),
					this.dataExportRepository.getGoalPeriods(userId),
					this.dataExportRepository.getGoalOverrides(userId),
					this.dataExportRepository.getSettings(userId),
					this.dataExportRepository.getTimezoneHistory(userId),
				]),
			{ isolationLevel: "repeatable read" },
		);

		const exportedAt = new Date().toISOString();
		const tagIdsByEntryId = new Map<number, number[]>();
		for (const entryTag of entryTags) {
			const tagIds = tagIdsByEntryId.get(entryTag.entry_id);
			if (tagIds === undefined) {
				tagIdsByEntryId.set(entryTag.entry_id, [entryTag.tag_id]);
			} else {
				tagIds.push(entryTag.tag_id);
			}
		}
		const goalBucketsByGoalId = indexByGoalId(goalBuckets);
		const goalRangesByGoalId = indexByGoalId(goalRanges);
		const goalPeriodsByGoalId = indexByGoalId(goalPeriods);
		const goalOverridesByGoalId = indexByGoalId(goalOverrides);

		const data: DataExportView = {
			ExportedAt: exportedAt,
			Entries: entries.map((entry) => ({
				Id: entry.id,
				BucketId: entry.time_bucket_id,
				StartTime: entry.start_time,
				EndTime: entry.end_time,
				Description: entry.description,
				TagIds: tagIdsByEntryId.get(entry.id) ?? [],
			})),
			Buckets: buckets.map((bucket) => ({
				Id: bucket.id,
				Name: bucket.name,
				Code: bucket.code,
				Color: bucket.color,
				Deleted: bucket.deleted,
			})),
			Tags: tags.map((tag) => ({
				Id: tag.id,
				Name: tag.name,
				Code: tag.code,
				Color: tag.color,
			})),
			Goals: goals.map((goal) => ({
				Id: goal.id,
				Name: goal.name,
				Code: goal.code,
				Color: goal.color,
				Favorite: goal.favorite,
				Weight: goal.weight,
				Hash: goal.hash,
				BucketIds: (goalBucketsByGoalId.get(goal.id) ?? [])
					.map((goalBucket) => goalBucket.time_bucket_id),
				Ranges: (goalRangesByGoalId.get(goal.id) ?? [])
					.map((range) => ({
						Id: range.id,
						Minimum: range.minimum,
						Maximum: range.maximum,
						TimeType: range.time_type,
					})),
				Periods: (goalPeriodsByGoalId.get(goal.id) ?? [])
					.map((period) => ({
						Id: period.id,
						StartTime: period.start_time,
						EndTime: period.end_time,
					})),
				Overrides: (goalOverridesByGoalId.get(goal.id) ?? [])
					.map((override) => ({
						Id: override.id,
						Date: override.date,
						Minimum: override.minimum,
						Maximum: override.maximum,
						Reason: override.reason,
					})),
			})),
			Settings:
				settings === null
					? null
					: {
							TimezoneId: settings.timezone_id,
							TimezoneName: settings.timezone_name,
							EntryFillType: settings.entry_fill_type,
							GoalPercentageCalculationType:
								settings.goal_percentage_calculation_type,
							TimezoneHistory: timezoneHistory.map((history) => ({
								TimezoneId: history.timezone_id,
								TimezoneName: history.timezone_name,
								ChangedAt: history.changed_at,
								ChangedBy: history.changed_by,
							})),
						},
		};

		const date = exportedAt.slice(0, 10);
		if (format === "csv") {
			return {
				Content: this.toCsv(data),
				ContentType: "text/csv; charset=utf-8",
				FileName: `timehex-export-${date}.csv`,
			};
		}

		return {
			Content: JSON.stringify(data),
			ContentType: "application/json; charset=utf-8",
			FileName: `timehex-export-${date}.json`,
		};
	}

	private toCsv(data: DataExportView): string {
		const rows: unknown[][] = [CSV_HEADERS.slice()];

		for (const entry of data.Entries) {
			rows.push([
				"Entry",
				entry.Id,
				"",
				"",
				"",
				"",
				entry.BucketId,
				entry.StartTime,
				entry.EndTime,
				entry.Description,
				JSON.stringify(entry.TagIds),
			]);
		}

		for (const bucket of data.Buckets) {
			rows.push([
				"Bucket",
				bucket.Id,
				bucket.Name,
				bucket.Code,
				bucket.Color,
				bucket.Deleted,
			]);
		}

		for (const tag of data.Tags) {
			rows.push(["Tag", tag.Id, tag.Name, tag.Code, tag.Color]);
		}

		for (const goal of data.Goals) {
			rows.push([
				"Goal",
				goal.Id,
				goal.Name,
				goal.Code,
				goal.Color,
				"",
				"",
				"",
				"",
				"",
				"",
				goal.Favorite,
				goal.Weight,
				goal.Hash,
				JSON.stringify(goal.BucketIds),
				JSON.stringify(goal.Ranges),
				JSON.stringify(goal.Periods),
				JSON.stringify(goal.Overrides),
			]);
		}

		if (data.Settings !== null) {
			rows.push([
				"Settings",
				"",
				"",
				"",
				"",
				"",
				"",
				"",
				"",
				"",
				"",
				"",
				"",
				"",
				"",
				"",
				"",
				"",
				data.Settings.TimezoneId,
				data.Settings.TimezoneName,
				data.Settings.EntryFillType,
				data.Settings.GoalPercentageCalculationType,
				JSON.stringify(data.Settings.TimezoneHistory),
			]);
		}

		return rows
			.map((row) =>
				CSV_HEADERS.map((_, index) => this.escapeCsv(row[index])).join(","),
			)
			.join("\n");
	}

	private escapeCsv(value: unknown): string {
		if (value === null || value === undefined) return "";

		const text =
			typeof value === "string" && /^\s*[=+\-@]/.test(value)
				? `'${value}`
				: String(value);
		return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
	}
}
