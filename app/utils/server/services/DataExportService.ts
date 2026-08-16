import { strToU8, zip } from "fflate";
import type { ITransactionManager } from "../interfaces/ITransactionManager";
import type { IDataExportRepository } from "../repositories/interfaces/IDataExportRepository";
import type { IDataExportService } from "./interfaces/IDataExportService";
import type {
	DataExportGoalOverrideView,
	DataExportGoalPeriodView,
	DataExportGoalRangeView,
	DataExportView,
} from "~~/shared/types/view/DataExportView";

type DataExportServiceDependencies = {
	dataExportRepository: IDataExportRepository;
	transactionManager: ITransactionManager;
};

type CsvValue = string | number | boolean | null;

export class DataExportService implements IDataExportService {
	private dataExportRepository: IDataExportRepository;
	private transactionManager: ITransactionManager;
	private inFlightExports = new Map<number, Promise<DataExportView>>();

	constructor({ dataExportRepository, transactionManager }: DataExportServiceDependencies) {
		this.dataExportRepository = dataExportRepository;
		this.transactionManager = transactionManager;
	}

	async getDataExport(userId: number): Promise<DataExportView> {
		const existingExport = this.inFlightExports.get(userId);
		if (existingExport !== undefined) return await existingExport;

		const exportPromise = this.buildDataExport(userId);
		this.inFlightExports.set(userId, exportPromise);

		try {
			return await exportPromise;
		} finally {
			if (this.inFlightExports.get(userId) === exportPromise) {
				this.inFlightExports.delete(userId);
			}
		}
	}

	private async buildDataExport(userId: number): Promise<DataExportView> {
		// A read-only repeatable-read transaction gives every table the same
		// snapshot while using just one pool connection. Sequential reads keep a
		// single export from competing with ordinary requests for the whole pool.
		const rows = await this.transactionManager.run(async () => ({
			entries: await this.dataExportRepository.getEntries(userId),
			entryTags: await this.dataExportRepository.getEntryTags(userId),
			buckets: await this.dataExportRepository.getBuckets(userId),
			tags: await this.dataExportRepository.getTags(userId),
			goals: await this.dataExportRepository.getGoals(userId),
			goalBuckets: await this.dataExportRepository.getGoalBuckets(userId),
			goalRanges: await this.dataExportRepository.getGoalRanges(userId),
			goalPeriods: await this.dataExportRepository.getGoalPeriods(userId),
			goalOverrides: await this.dataExportRepository.getGoalOverrides(userId),
			settings: await this.dataExportRepository.getSettings(userId),
			timezoneHistory: await this.dataExportRepository.getTimezoneHistory(userId),
		}), {
			isolationLevel: "repeatable read",
			accessMode: "read only",
		});
		const {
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
		} = rows;

		const tagIdsByEntryId = new Map<number, number[]>();
		for (const entryTag of entryTags) {
			const tagIds = tagIdsByEntryId.get(entryTag.entry_id) ?? [];
			tagIds.push(entryTag.tag_id);
			tagIdsByEntryId.set(entryTag.entry_id, tagIds);
		}

		const bucketIdsByGoalId = new Map<number, number[]>();
		for (const goalBucket of goalBuckets) {
			const bucketIds = bucketIdsByGoalId.get(goalBucket.time_goal_id) ?? [];
			bucketIds.push(goalBucket.time_bucket_id);
			bucketIdsByGoalId.set(goalBucket.time_goal_id, bucketIds);
		}

		const rangesByGoalId = groupByGoalId(
			goalRanges.map((range) => ({
				goalId: range.time_goal_id,
				value: {
					Id: range.id,
					Minimum: range.minimum,
					Maximum: range.maximum,
					TimeType: range.time_type,
				} satisfies DataExportGoalRangeView,
			})),
		);
		const periodsByGoalId = groupByGoalId(
			goalPeriods.map((period) => ({
				goalId: period.time_goal_id,
				value: {
					Id: period.id,
					StartTime: period.start_time,
					EndTime: period.end_time,
				} satisfies DataExportGoalPeriodView,
			})),
		);
		const overridesByGoalId = groupByGoalId(
			goalOverrides.map((override) => ({
				goalId: override.time_goal_id,
				value: {
					Id: override.id,
					Date: override.date,
					Minimum: override.minimum,
					Maximum: override.maximum,
					Reason: override.reason,
				} satisfies DataExportGoalOverrideView,
			})),
		);

		return {
			ExportedAt: new Date().toISOString(),
			TimeEntries: entries.map((entry) => ({
				Id: entry.id,
				TimeBucketId: entry.time_bucket_id,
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
				BucketIds: bucketIdsByGoalId.get(goal.id) ?? [],
				Ranges: rangesByGoalId.get(goal.id) ?? [],
				Periods: periodsByGoalId.get(goal.id) ?? [],
				Overrides: overridesByGoalId.get(goal.id) ?? [],
			})),
			Settings: settings === null
				? null
				: {
					Username: settings.username,
					Email: settings.email,
					EmailVerified: settings.email_verified,
					TimezoneId: settings.timezone_id,
					Timezone: settings.timezone_name,
					EntryFillType: settings.entry_fill_type,
					GoalPercentageCalculationType: settings.goal_percentage_calculation_type,
				},
			TimezoneHistory: timezoneHistory.map((history) => ({
				Id: history.id,
				TimezoneId: history.timezone_id,
				Timezone: history.timezone_name,
				ChangedAt: history.changed_at,
				ChangedBy: history.changed_by,
			})),
		};
	}

	getCsvFiles(data: DataExportView): Record<string, string> {
		return {
			"export_metadata.csv": toCsv(
				["ExportedAt"],
				[[data.ExportedAt]],
			),
			"time_entries.csv": toCsv(
				["Id", "TimeBucketId", "StartTime", "EndTime", "Description", "TagIds"],
				data.TimeEntries.map((entry) => [
					entry.Id,
					entry.TimeBucketId,
					entry.StartTime,
					entry.EndTime,
					entry.Description,
					entry.TagIds.join(";"),
				]),
			),
			"buckets.csv": toCsv(
				["Id", "Name", "Code", "Color", "Deleted"],
				data.Buckets.map((bucket) => [bucket.Id, bucket.Name, bucket.Code, bucket.Color, bucket.Deleted]),
			),
			"tags.csv": toCsv(
				["Id", "Name", "Code", "Color"],
				data.Tags.map((tag) => [tag.Id, tag.Name, tag.Code, tag.Color]),
			),
			"goals.csv": toCsv(
				["Id", "Name", "Code", "Color", "Favorite", "Weight", "Hash", "BucketIds"],
				data.Goals.map((goal) => [
					goal.Id,
					goal.Name,
					goal.Code,
					goal.Color,
					goal.Favorite,
					goal.Weight,
					goal.Hash,
					goal.BucketIds.join(";"),
				]),
			),
			"goal_ranges.csv": toCsv(
				["Id", "TimeGoalId", "Minimum", "Maximum", "TimeType"],
				data.Goals.flatMap((goal) => goal.Ranges.map((range) => [
					range.Id,
					goal.Id,
					range.Minimum,
					range.Maximum,
					range.TimeType,
				])),
			),
			"goal_periods.csv": toCsv(
				["Id", "TimeGoalId", "StartTime", "EndTime"],
				data.Goals.flatMap((goal) => goal.Periods.map((period) => [
					period.Id,
					goal.Id,
					period.StartTime,
					period.EndTime,
				])),
			),
			"goal_overrides.csv": toCsv(
				["Id", "TimeGoalId", "Date", "Minimum", "Maximum", "Reason"],
				data.Goals.flatMap((goal) => goal.Overrides.map((override) => [
					override.Id,
					goal.Id,
					override.Date,
					override.Minimum,
					override.Maximum,
					override.Reason,
				])),
			),
			"settings.csv": toCsv(
				["Username", "Email", "EmailVerified", "TimezoneId", "Timezone", "EntryFillType", "GoalPercentageCalculationType"],
				data.Settings === null
					? []
					: [[
						data.Settings.Username,
						data.Settings.Email,
						data.Settings.EmailVerified,
						data.Settings.TimezoneId,
						data.Settings.Timezone,
						data.Settings.EntryFillType,
						data.Settings.GoalPercentageCalculationType,
					]],
			),
			"timezone_history.csv": toCsv(
				["Id", "TimezoneId", "Timezone", "ChangedAt", "ChangedBy"],
				data.TimezoneHistory.map((history) => [
					history.Id,
					history.TimezoneId,
					history.Timezone,
					history.ChangedAt,
					history.ChangedBy,
				]),
			),
		};
	}

	async getCsvZip(data: DataExportView): Promise<Uint8Array> {
		const files = Object.fromEntries(
			Object.entries(this.getCsvFiles(data)).map(([filename, contents]) => [filename, strToU8(contents)]),
		);

		// fflate moves sufficiently large inputs to workers; small exports may
		// complete inline, where their compression cost is correspondingly small.
		return await new Promise((resolve, reject) => {
			zip(files, { level: 6 }, (error, archive) => {
				if (error) reject(error);
				else resolve(archive);
			});
		});
	}
}

function groupByGoalId<T>(items: { goalId: number; value: T }[]): Map<number, T[]> {
	const grouped = new Map<number, T[]>();
	for (const item of items) {
		const values = grouped.get(item.goalId) ?? [];
		values.push(item.value);
		grouped.set(item.goalId, values);
	}
	return grouped;
}

function toCsv(headers: string[], rows: CsvValue[][]): string {
	return "\uFEFF" + [headers, ...rows]
		.map((row) => row.map(escapeCsvValue).join(","))
		.join("\r\n") + "\r\n";
}

function escapeCsvValue(value: CsvValue): string {
	if (value === null) return "";
	let text = String(value);
	// Spreadsheet applications execute cells beginning with these characters
	// as formulas. Preserve the visible value while forcing a text cell.
	if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
	return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}
