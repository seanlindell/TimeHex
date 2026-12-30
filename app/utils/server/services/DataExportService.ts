import { DateTime } from "luxon";
import { zip, type Zippable } from "fflate";
import type { IExportRepository } from "../repositories/interfaces/IExportRepository";
import type { ITransactionManager } from "../interfaces/ITransactionManager";
import type { DataExportFile, IDataExportService } from "./interfaces/IDataExportService";
import type { DataExportView } from "~~/shared/types/view/DataExportView";
import { toCsv, type CsvValue } from "../csv";

interface DataExportServiceDependencies {
    exportRepository: IExportRepository;
    transactionManager: ITransactionManager;
}

/** How the CSV files write a moment: wall-clock time in the account's zone, which a spreadsheet parses. */
const LOCAL_TIME_FORMAT = "yyyy-MM-dd HH:mm:ss";

const README = `TimeHex data export
===================

One CSV file per table, UTF-8, comma-separated, with a header row. The JSON
export (Settings > Export Your Data, or GET /api/export/json) holds the same
data as a single document.

Times
  *_unix columns are Unix timestamps in seconds (UTC).
  *_local columns are the same moments as wall-clock time in the account's
  current time zone (settings.csv), formatted yyyy-MM-dd HH:mm:ss.
  Goal minimums and maximums are durations in seconds; empty means no limit.

Ids
  Ids are TimeHex's own and link the files together: entries.csv bucket_id is
  an id in buckets.csv, tag_ids are ids in tags.csv (separated by ";"), and
  goal_id in the goal_*.csv files is an id in goals.csv.

Text
  A text cell that begins with = + - @, a tab or a line break, even after
  leading spaces or other invisible characters, is written with a leading
  apostrophe, so that a spreadsheet shows it as text instead of running it as
  a formula. The JSON export carries the text unchanged.

Files
  settings.csv          the account's settings (one row)
  timezone_history.csv  every time zone change, oldest first
  buckets.csv           every bucket, deleted ones included (deleted = true)
  tags.csv              every tag
  entries.csv           every finished time entry, oldest first
  goals.csv             every goal, with the buckets it counts
  goal_ranges.csv       each goal's minimum/maximum per day type
  goal_periods.csv      when each goal was live (empty end = still live)
  goal_overrides.csv    one-day replacements for a goal's minimum/maximum
  dashboard_widgets.csv the dashboard layout in display order, each widget's
                        settings as JSON
  browser_triggers.csv  the browser triggers the account syncs, in run order,
                        each rule as JSON (created/updated are Unix
                        milliseconds)
`;

export class DataExportService implements IDataExportService {

    private exportRepository: IExportRepository;
    private transactionManager: ITransactionManager;

    constructor({ exportRepository, transactionManager }: DataExportServiceDependencies) {
        this.exportRepository = exportRepository;
        this.transactionManager = transactionManager;
    }

    async getExport(userId: number): Promise<DataExportView> {
        // One snapshot for every read, so an entry can never name a tag or
        // bucket that a concurrent write removed between two of the reads.
        // The reads run one after another: a transaction holds a single
        // connection, so they could not overlap anyway, and an export never
        // takes more than one connection from the pool.
        const rows = await this.transactionManager.runReadOnlySnapshot(async () => ({
            settings: await this.exportRepository.getSettings(userId),
            timezoneHistory: await this.exportRepository.getTimezoneHistory(userId),
            buckets: await this.exportRepository.getBuckets(userId),
            tags: await this.exportRepository.getTags(userId),
            entries: await this.exportRepository.getEntries(userId),
            entryTags: await this.exportRepository.getEntryTags(userId),
            goals: await this.exportRepository.getGoals(userId),
            goalBuckets: await this.exportRepository.getGoalBuckets(userId),
            goalRanges: await this.exportRepository.getGoalRanges(userId),
            goalPeriods: await this.exportRepository.getGoalPeriods(userId),
            goalOverrides: await this.exportRepository.getGoalOverrides(userId),
            dashboardWidgets: await this.exportRepository.getDashboardWidgets(userId),
            browserTriggers: await this.exportRepository.getBrowserTriggers(userId),
        }));

        const tagIdsByEntry = groupBy(rows.entryTags, (link) => link.entry_id, (link) => link.tag_id);
        const bucketIdsByGoal = groupBy(rows.goalBuckets, (link) => link.time_goal_id, (link) => link.time_bucket_id);
        const rangesByGoal = groupBy(rows.goalRanges, (range) => range.time_goal_id, (range) => ({
            TimeType: range.time_type,
            Minimum: range.minimum,
            Maximum: range.maximum,
        }));
        const periodsByGoal = groupBy(rows.goalPeriods, (period) => period.time_goal_id, (period) => ({
            StartTime: period.start_time,
            EndTime: period.end_time,
        }));
        const overridesByGoal = groupBy(rows.goalOverrides, (override) => override.time_goal_id, (override) => ({
            Id: override.id,
            Date: override.date,
            Minimum: override.minimum,
            Maximum: override.maximum,
            Reason: override.reason,
        }));

        const timezoneHistory = rows.timezoneHistory.map((change) => ({
            Timezone: change.timezone_name,
            ChangedAt: change.changed_at,
            ChangedBy: change.changed_by,
        }));

        return {
            FormatVersion: 1,
            ExportedAt: Math.floor(Date.now() / 1000),
            Settings: rows.settings == null ? null : {
                Timezone: rows.settings.timezone_name,
                EntryFillType: rows.settings.entry_fill_type,
                GoalPercentageCalculationType: rows.settings.goal_percentage_calculation_type,
                DayCompletionStyle: rows.settings.day_completion_style,
                ForgottenTimerHours: rows.settings.forgotten_timer_hours,
                ClockFormat: rows.settings.clock_format,
                TimezoneHistory: timezoneHistory,
            },
            // At the top level as well, so an account with no settings row
            // still exports its history (#289).
            TimezoneHistory: timezoneHistory,
            Buckets: rows.buckets.map((bucket) => ({
                Id: bucket.id,
                Name: bucket.name,
                Code: bucket.code,
                Color: bucket.color,
                Deleted: bucket.deleted,
            })),
            Tags: rows.tags.map((tag) => ({
                Id: tag.id,
                Name: tag.name,
                Code: tag.code,
                Color: tag.color,
            })),
            Entries: rows.entries.map((entry) => ({
                Id: entry.id,
                BucketId: entry.time_bucket_id,
                StartTime: entry.start_time,
                EndTime: entry.end_time,
                Description: entry.description,
                TagIds: tagIdsByEntry.get(entry.id) ?? [],
            })),
            Goals: rows.goals.map((goal) => ({
                Id: goal.id,
                Name: goal.name,
                Code: goal.code,
                Color: goal.color,
                Favorite: goal.favorite,
                Weight: goal.weight,
                BucketIds: bucketIdsByGoal.get(goal.id) ?? [],
                Ranges: rangesByGoal.get(goal.id) ?? [],
                Periods: periodsByGoal.get(goal.id) ?? [],
                Overrides: overridesByGoal.get(goal.id) ?? [],
            })),
            DashboardWidgets: rows.dashboardWidgets.map((widget) => ({
                Id: widget.id,
                WidgetType: widget.widget_type,
                Position: widget.position,
                Config: widget.config,
            })),
            BrowserTriggers: rows.browserTriggers.map((trigger) => ({
                Id: trigger.uuid,
                Name: trigger.name,
                Enabled: trigger.enabled,
                Position: trigger.position,
                Definition: trigger.definition,
                CreatedAt: trigger.created_at,
                UpdatedAt: trigger.updated_at,
            })),
        };
    }

    async getJsonFile(userId: number): Promise<DataExportFile> {
        const view = await this.getExport(userId);

        return {
            FileName: `${exportBaseName(view)}.json`,
            ContentType: "application/json; charset=utf-8",
            Body: JSON.stringify(view, null, 2),
        };
    }

    async getCsvArchive(userId: number): Promise<DataExportFile> {
        const view = await this.getExport(userId);
        const baseName = exportBaseName(view);
        const files = buildCsvFiles(view);

        const encoder = new TextEncoder();
        const folder: Zippable = { "README.txt": encoder.encode(README.replaceAll("\n", "\r\n")) };
        for (const [name, content] of Object.entries(files)) {
            folder[name] = encoder.encode(content);
        }

        return {
            FileName: `${baseName}.zip`,
            ContentType: "application/zip",
            // fflate's async zip compresses off the event loop, so a large
            // history does not stall every other request while it is packed.
            Body: await zipAsync({ [baseName]: folder }),
        };
    }
}

/**
 * The CSV rendering of an export, one file per table. Spreadsheet-friendly
 * rather than a mirror of the JSON: entries carry their bucket and tag codes
 * and a local-time column beside each timestamp, so the file is readable
 * without a lookup, while the id columns still let the tables be joined.
 */
export function buildCsvFiles(view: DataExportView): Record<string, string> {
    const zone = resolveZone(view.Settings?.Timezone ?? null);
    const local = (seconds: number | null): string | null =>
        seconds == null ? null : DateTime.fromSeconds(seconds, { zone }).toFormat(LOCAL_TIME_FORMAT);

    const bucketsById = new Map(view.Buckets.map((bucket) => [bucket.Id, bucket]));
    const tagsById = new Map(view.Tags.map((tag) => [tag.Id, tag]));
    const joinIds = (ids: number[]): string => ids.join(";");
    const joinCodes = (ids: number[], lookup: Map<number, { Code: string }>): string =>
        ids.map((id) => lookup.get(id)?.Code ?? "").join(";");

    const settings = view.Settings;

    return {
        "settings.csv": toCsv(
            ["timezone", "entry_fill_type", "goal_percentage_calculation_type", "day_completion_style", "forgotten_timer_hours", "clock_format"],
            settings == null ? [] : [[
                settings.Timezone,
                settings.EntryFillType,
                settings.GoalPercentageCalculationType,
                settings.DayCompletionStyle,
                settings.ForgottenTimerHours,
                settings.ClockFormat,
            ]],
        ),
        "timezone_history.csv": toCsv(
            ["changed_at_unix", "changed_at_utc", "timezone", "changed_by"],
            view.TimezoneHistory.map((change) => [
                change.ChangedAt,
                DateTime.fromSeconds(change.ChangedAt, { zone: "utc" }).toFormat(LOCAL_TIME_FORMAT),
                change.Timezone,
                change.ChangedBy,
            ]),
        ),
        "buckets.csv": toCsv(
            ["id", "code", "name", "color", "deleted"],
            view.Buckets.map((bucket) => [bucket.Id, bucket.Code, bucket.Name, bucket.Color, bucket.Deleted]),
        ),
        "tags.csv": toCsv(
            ["id", "code", "name", "color"],
            view.Tags.map((tag) => [tag.Id, tag.Code, tag.Name, tag.Color]),
        ),
        "entries.csv": toCsv(
            [
                "id",
                "bucket_id",
                "bucket_code",
                "bucket_name",
                "start_unix",
                "end_unix",
                "start_local",
                "end_local",
                "duration_seconds",
                "duration_hours",
                "description",
                "tag_ids",
                "tag_codes",
            ],
            view.Entries.map((entry): CsvValue[] => {
                const bucket = bucketsById.get(entry.BucketId);
                const seconds = entry.EndTime - entry.StartTime;
                return [
                    entry.Id,
                    entry.BucketId,
                    bucket?.Code ?? null,
                    bucket?.Name ?? null,
                    entry.StartTime,
                    entry.EndTime,
                    local(entry.StartTime),
                    local(entry.EndTime),
                    seconds,
                    Math.round((seconds / 3600) * 10000) / 10000,
                    entry.Description,
                    joinIds(entry.TagIds),
                    joinCodes(entry.TagIds, tagsById),
                ];
            }),
        ),
        "goals.csv": toCsv(
            ["id", "code", "name", "color", "favorite", "weight", "bucket_ids", "bucket_codes"],
            view.Goals.map((goal) => [
                goal.Id,
                goal.Code,
                goal.Name,
                goal.Color,
                goal.Favorite,
                goal.Weight,
                joinIds(goal.BucketIds),
                joinCodes(goal.BucketIds, bucketsById),
            ]),
        ),
        "goal_ranges.csv": toCsv(
            ["goal_id", "goal_code", "time_type", "minimum_seconds", "maximum_seconds"],
            view.Goals.flatMap((goal) =>
                goal.Ranges.map((range) => [goal.Id, goal.Code, range.TimeType, range.Minimum, range.Maximum]),
            ),
        ),
        "goal_periods.csv": toCsv(
            ["goal_id", "goal_code", "start_unix", "end_unix", "start_local", "end_local"],
            view.Goals.flatMap((goal) =>
                goal.Periods.map((period) => [
                    goal.Id,
                    goal.Code,
                    period.StartTime,
                    period.EndTime,
                    local(period.StartTime),
                    local(period.EndTime),
                ]),
            ),
        ),
        "goal_overrides.csv": toCsv(
            ["id", "goal_id", "goal_code", "date", "minimum_seconds", "maximum_seconds", "reason"],
            view.Goals.flatMap((goal) =>
                goal.Overrides.map((override) => [
                    override.Id,
                    goal.Id,
                    goal.Code,
                    override.Date,
                    override.Minimum,
                    override.Maximum,
                    override.Reason,
                ]),
            ),
        ),
        "dashboard_widgets.csv": toCsv(
            ["id", "position", "widget_type", "config_json"],
            view.DashboardWidgets.map((widget) => [
                widget.Id,
                widget.Position,
                widget.WidgetType,
                widget.Config == null ? null : JSON.stringify(widget.Config),
            ]),
        ),
        "browser_triggers.csv": toCsv(
            ["id", "position", "name", "enabled", "event", "created_unix_ms", "updated_unix_ms", "definition_json"],
            view.BrowserTriggers.map((trigger) => [
                trigger.Id,
                trigger.Position,
                trigger.Name,
                trigger.Enabled,
                trigger.Definition.event,
                trigger.CreatedAt,
                trigger.UpdatedAt,
                JSON.stringify(trigger.Definition),
            ]),
        ),
    };
}

/** `timehex-export-2026-11-14`, dated in the account's own zone. */
function exportBaseName(view: DataExportView): string {
    const date = DateTime.fromSeconds(view.ExportedAt, { zone: resolveZone(view.Settings?.Timezone ?? null) }).toISODate();
    return `timehex-export-${date}`;
}

/** The account's zone when luxon knows it, UTC otherwise, so a bad name cannot break the export. */
function resolveZone(name: string | null): string {
    return name != null && DateTime.local().setZone(name).isValid ? name : "utc";
}

function groupBy<TRow, TValue>(
    rows: TRow[],
    key: (row: TRow) => number,
    value: (row: TRow) => TValue,
): Map<number, TValue[]> {
    const grouped = new Map<number, TValue[]>();
    for (const row of rows) {
        const list = grouped.get(key(row));
        if (list) list.push(value(row));
        else grouped.set(key(row), [value(row)]);
    }
    return grouped;
}

function zipAsync(files: Zippable): Promise<Uint8Array> {
    return new Promise((done, fail) => {
        zip(files, (error, data) => (error ? fail(error) : done(data)));
    });
}
