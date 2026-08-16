import { strToU8, zip } from "fflate";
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
};

type CsvValue = string | number | boolean | null;

export class DataExportService implements IDataExportService {
	private dataExportRepository: IDataExportRepository;

	constructor({ dataExportRepository }: DataExportServiceDependencies) {
		this.dataExportRepository = dataExportRepository;
	}

	async getDataExport(userId: number): Promise<DataExportView> {
		// Keep each batch below pg.Pool's default connection limit. A single
		// export should leave capacity for the rest of the application.
		const [entries, entryTags, buckets, tags] = await Promise.all([
			this.dataExportRepository.getEntries(userId),
			this.dataExportRepository.getEntryTags(userId),
			this.dataExportRepository.getBuckets(userId),
			this.dataExportRepository.getTags(userId),
		]);
		const [
			goals,
			goalBuckets,
			goalRanges,
			goalPeriods,
		] = await Promise.all([
			this.dataExportRepository.getGoals(userId),
			this.dataExportRepository.getGoalBuckets(userId),
			this.dataExportRepository.getGoalRanges(userId),
			this.dataExportRepository.getGoalPeriods(userId),
		]);
		const [goalOverrides, settings, timezoneHistory] = await Promise.all([
			this.dataExportRepository.getGoalOverrides(userId),
			this.dataExportRepository.getSettings(userId),
			this.dataExportRepository.getTimezoneHistory(userId),
		]);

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
