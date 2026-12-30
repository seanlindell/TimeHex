import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { unzipSync } from "fflate";
import { DataExportService, buildCsvFiles } from "~~/app/utils/server/services/DataExportService";
import { mockExportRepository, mockTransactionManager } from "../helpers/mocks";
import type { IExportRepository } from "~~/app/utils/server/repositories/interfaces/IExportRepository";
import type { ITransactionManager } from "~~/app/utils/server/interfaces/ITransactionManager";
import type { DataExportView } from "~~/shared/types/view/DataExportView";

// 2026-11-14T15:00:00Z — 10:00 in New York, the next day in Tokyo.
const NOW_MS = Date.UTC(2026, 10, 14, 15, 0, 0);
const NOW = NOW_MS / 1000;

/** A CSV file's rows, without its byte-order mark and final line break. */
const rowsOf = (csv: string): string[] => csv.slice(1, -2).split("\r\n");

const TRIGGER_DEFINITION = {
	version: 1,
	event: "focus",
	match: { include: [{ kind: "domain", value: "youtube.com" }], exclude: [] },
	conditions: { type: "group", match: "all", conditions: [] },
	actions: [{ type: "startTimer", bucketId: 1, tagIds: [], description: "", whenRunning: "switch" }],
	cooldownMinutes: 0,
} as const;

describe("DataExportService", () => {
	let exportRepository: IExportRepository;
	let transactionManager: ITransactionManager;
	let service: DataExportService;

	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(NOW_MS);

		exportRepository = mockExportRepository();
		transactionManager = mockTransactionManager();
		service = new DataExportService({ exportRepository, transactionManager });

		vi.mocked(exportRepository.getSettings).mockResolvedValue({
			timezone_name: "America/New_York",
			entry_fill_type: "end_time",
			goal_percentage_calculation_type: "weight_per_goal",
			day_completion_style: "dot",
			forgotten_timer_hours: 4,
			clock_format: "automatic",
		});
		vi.mocked(exportRepository.getTimezoneHistory).mockResolvedValue([
			{ timezone_name: "Europe/London", changed_at: 1_700_000_000, changed_by: "sam" },
			{ timezone_name: "America/New_York", changed_at: 1_710_000_000, changed_by: "sam" },
		]);
		vi.mocked(exportRepository.getBuckets).mockResolvedValue([
			{ id: 1, name: "Work", code: "WRK", color: "#112233", user_id: 7, deleted: false },
			{ id: 2, name: "Old", code: "OLD", color: "#445566", user_id: 7, deleted: true },
		]);
		vi.mocked(exportRepository.getTags).mockResolvedValue([
			{ id: 10, name: "Focus", code: "FOC", color: "#abcdef", user_id: 7 },
			{ id: 11, name: "Calls", code: "CAL", color: "#fedcba", user_id: 7 },
		]);
		vi.mocked(exportRepository.getEntries).mockResolvedValue([
			// 2025-11-14 09:00–10:30 in New York.
			{ id: 100, time_bucket_id: 1, user_id: 7, start_time: 1_763_128_800, end_time: 1_763_134_200, description: "Report, part \"one\"" },
			{ id: 101, time_bucket_id: 2, user_id: 7, start_time: 1_763_200_000, end_time: 1_763_200_900, description: null },
		]);
		vi.mocked(exportRepository.getEntryTags).mockResolvedValue([
			{ id: 1, entry_id: 100, tag_id: 10 },
			{ id: 2, entry_id: 100, tag_id: 11 },
		]);
		vi.mocked(exportRepository.getGoals).mockResolvedValue([
			{ id: 50, name: "Ship it", code: "SHP", color: "#00ff00", user_id: 7, favorite: true, weight: "1.5", hash: "abc" },
			{ id: 51, name: "Bare", code: "BAR", color: "#0000ff", user_id: 7, favorite: false, weight: "1", hash: null },
		]);
		vi.mocked(exportRepository.getGoalBuckets).mockResolvedValue([
			{ id: 1, time_goal_id: 50, time_bucket_id: 1 },
			{ id: 2, time_goal_id: 50, time_bucket_id: 2 },
		]);
		vi.mocked(exportRepository.getGoalRanges).mockResolvedValue([
			{ id: 1, time_goal_id: 50, minimum: 3600, maximum: null, time_type: "weekdays" },
			{ id: 2, time_goal_id: 50, minimum: null, maximum: 7200, time_type: "weekends" },
		]);
		vi.mocked(exportRepository.getGoalPeriods).mockResolvedValue([
			{ id: 1, time_goal_id: 50, user_id: 7, start_time: 1_700_000_000, end_time: 1_700_086_400 },
			{ id: 2, time_goal_id: 50, user_id: 7, start_time: 1_710_000_000, end_time: null },
		]);
		vi.mocked(exportRepository.getGoalOverrides).mockResolvedValue([
			{ id: 9, time_goal_id: 50, date: "2026-11-11", minimum: 0, maximum: null, reason: "=holiday" },
		]);
		vi.mocked(exportRepository.getDashboardWidgets).mockResolvedValue([
			{ id: 30, user_id: 7, widget_type: "time-activity-today", position: 0, config: null },
			{ id: 31, user_id: 7, widget_type: "bucket-totals", position: 1, config: { type: "bucket-totals", monthsAgo: 2 } },
		]);
		vi.mocked(exportRepository.getBrowserTriggers).mockResolvedValue([
			{
				id: 40,
				user_id: 7,
				uuid: "6f1c2f9e-5a43-4c1e-9d3a-2b7c8e9f0a11",
				name: "YouTube is leisure",
				enabled: true,
				position: 0,
				definition: structuredClone(TRIGGER_DEFINITION) as never,
				created_at: 1_763_000_000_000,
				updated_at: 1_763_000_500_000,
			},
		]);
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	describe("getExport", () => {
		it("reads every table inside one read-only snapshot", async () => {
			await service.getExport(7);

			expect(transactionManager.runReadOnlySnapshot).toHaveBeenCalledTimes(1);
			expect(transactionManager.run).not.toHaveBeenCalled();
			for (const method of Object.values(exportRepository)) {
				expect(method).toHaveBeenCalledTimes(1);
				expect(method).toHaveBeenCalledWith(7);
			}
		});

		it("maps every table and links children to their parents", async () => {
			const view = await service.getExport(7);

			expect(view).toEqual<DataExportView>({
				FormatVersion: 1,
				ExportedAt: NOW,
				Settings: {
					Timezone: "America/New_York",
					EntryFillType: "end_time",
					GoalPercentageCalculationType: "weight_per_goal",
					DayCompletionStyle: "dot",
					ForgottenTimerHours: 4,
					ClockFormat: "automatic",
					TimezoneHistory: [
						{ Timezone: "Europe/London", ChangedAt: 1_700_000_000, ChangedBy: "sam" },
						{ Timezone: "America/New_York", ChangedAt: 1_710_000_000, ChangedBy: "sam" },
					],
				},
				TimezoneHistory: [
					{ Timezone: "Europe/London", ChangedAt: 1_700_000_000, ChangedBy: "sam" },
					{ Timezone: "America/New_York", ChangedAt: 1_710_000_000, ChangedBy: "sam" },
				],
				Buckets: [
					{ Id: 1, Name: "Work", Code: "WRK", Color: "#112233", Deleted: false },
					{ Id: 2, Name: "Old", Code: "OLD", Color: "#445566", Deleted: true },
				],
				Tags: [
					{ Id: 10, Name: "Focus", Code: "FOC", Color: "#abcdef" },
					{ Id: 11, Name: "Calls", Code: "CAL", Color: "#fedcba" },
				],
				Entries: [
					{ Id: 100, BucketId: 1, StartTime: 1_763_128_800, EndTime: 1_763_134_200, Description: "Report, part \"one\"", TagIds: [10, 11] },
					{ Id: 101, BucketId: 2, StartTime: 1_763_200_000, EndTime: 1_763_200_900, Description: null, TagIds: [] },
				],
				Goals: [
					{
						Id: 50,
						Name: "Ship it",
						Code: "SHP",
						Color: "#00ff00",
						Favorite: true,
						Weight: "1.5",
						BucketIds: [1, 2],
						Ranges: [
							{ TimeType: "weekdays", Minimum: 3600, Maximum: null },
							{ TimeType: "weekends", Minimum: null, Maximum: 7200 },
						],
						Periods: [
							{ StartTime: 1_700_000_000, EndTime: 1_700_086_400 },
							{ StartTime: 1_710_000_000, EndTime: null },
						],
						Overrides: [
							{ Id: 9, Date: "2026-11-11", Minimum: 0, Maximum: null, Reason: "=holiday" },
						],
					},
					{
						Id: 51,
						Name: "Bare",
						Code: "BAR",
						Color: "#0000ff",
						Favorite: false,
						Weight: "1",
						BucketIds: [],
						Ranges: [],
						Periods: [],
						Overrides: [],
					},
				],
				DashboardWidgets: [
					{ Id: 30, WidgetType: "time-activity-today", Position: 0, Config: null },
					{ Id: 31, WidgetType: "bucket-totals", Position: 1, Config: { type: "bucket-totals", monthsAgo: 2 } },
				],
				BrowserTriggers: [
					{
						Id: "6f1c2f9e-5a43-4c1e-9d3a-2b7c8e9f0a11",
						Name: "YouTube is leisure",
						Enabled: true,
						Position: 0,
						Definition: TRIGGER_DEFINITION,
						CreatedAt: 1_763_000_000_000,
						UpdatedAt: 1_763_000_500_000,
					},
				],
			});
		});

		it("exports an empty account as empty lists and null settings", async () => {
			for (const method of Object.values(exportRepository)) vi.mocked(method).mockResolvedValue([]);
			vi.mocked(exportRepository.getSettings).mockResolvedValue(null);

			const view = await service.getExport(7);

			expect(view).toEqual({
				FormatVersion: 1,
				ExportedAt: NOW,
				Settings: null,
				TimezoneHistory: [],
				Buckets: [],
				Tags: [],
				Entries: [],
				Goals: [],
				DashboardWidgets: [],
				BrowserTriggers: [],
			});
		});

		// #289 (DAT-14): the history used to live only inside Settings, so an
		// account with no settings row exported none of it.
		it("keeps the time zone history of an account with no settings row", async () => {
			vi.mocked(exportRepository.getSettings).mockResolvedValue(null);

			const view = await service.getExport(7);

			expect(view.Settings).toBeNull();
			expect(view.TimezoneHistory).toEqual([
				{ Timezone: "Europe/London", ChangedAt: 1_700_000_000, ChangedBy: "sam" },
				{ Timezone: "America/New_York", ChangedAt: 1_710_000_000, ChangedBy: "sam" },
			]);
			expect(rowsOf(buildCsvFiles(view)["timezone_history.csv"]!)).toEqual([
				"changed_at_unix,changed_at_utc,timezone,changed_by",
				"1700000000,2023-11-14 22:13:20,Europe/London,sam",
				"1710000000,2024-03-09 16:00:00,America/New_York,sam",
			]);
		});
	});

	describe("getJsonFile", () => {
		it("names the file by the date in the account's zone and keeps the text exact", async () => {
			const file = await service.getJsonFile(7);

			expect(file.FileName).toBe("timehex-export-2026-11-14.json");
			expect(file.ContentType).toBe("application/json; charset=utf-8");
			const parsed = JSON.parse(file.Body as string) as DataExportView;
			expect(parsed.Goals[0]!.Overrides[0]!.Reason).toBe("=holiday");
			expect(parsed).toEqual(await service.getExport(7));
		});

		it("dates the file in the account's zone, not the server's", async () => {
			vi.mocked(exportRepository.getSettings).mockResolvedValue({
				timezone_name: "Pacific/Kiritimati",
				entry_fill_type: "end_time",
				goal_percentage_calculation_type: "weight_per_goal",
				day_completion_style: "dot",
				forgotten_timer_hours: 4,
				clock_format: "automatic",
			});

			expect((await service.getJsonFile(7)).FileName).toBe("timehex-export-2026-11-15.json");
		});

		it("falls back to UTC for a zone it does not know", async () => {
			vi.mocked(exportRepository.getSettings).mockResolvedValue({
				timezone_name: "Not/AZone",
				entry_fill_type: "end_time",
				goal_percentage_calculation_type: "weight_per_goal",
				day_completion_style: "dot",
				forgotten_timer_hours: 4,
				clock_format: "automatic",
			});

			expect((await service.getJsonFile(7)).FileName).toBe("timehex-export-2026-11-14.json");
		});
	});

	describe("getCsvArchive", () => {
		it("zips one CSV per table and a README into a dated folder", async () => {
			const file = await service.getCsvArchive(7);

			expect(file.FileName).toBe("timehex-export-2026-11-14.zip");
			expect(file.ContentType).toBe("application/zip");

			const archive = unzipSync(file.Body as Uint8Array);
			const folder = "timehex-export-2026-11-14/";
			expect(Object.keys(archive).filter((name) => !name.endsWith("/")).sort()).toEqual([
				"README.txt",
				"browser_triggers.csv",
				"buckets.csv",
				"dashboard_widgets.csv",
				"entries.csv",
				"goal_overrides.csv",
				"goal_periods.csv",
				"goal_ranges.csv",
				"goals.csv",
				"settings.csv",
				"tags.csv",
				"timezone_history.csv",
			].map((name) => folder + name));

			const expected = buildCsvFiles(await service.getExport(7));
			// ignoreBOM keeps the byte-order mark in the decoded text, so the
			// comparison proves each file really starts with one.
			const decoder = new TextDecoder("utf-8", { ignoreBOM: true });
			for (const [name, content] of Object.entries(expected)) {
				expect(decoder.decode(archive[folder + name]!)).toBe(content);
			}
			expect(decoder.decode(archive[`${folder}README.txt`]!)).toContain("entries.csv");
		});
	});
});

describe("buildCsvFiles", () => {
	const view: DataExportView = {
		FormatVersion: 1,
		ExportedAt: NOW,
		Settings: {
			Timezone: "America/New_York",
			EntryFillType: "split_time",
			GoalPercentageCalculationType: "weight_per_minute",
			DayCompletionStyle: "bar",
			ForgottenTimerHours: 4,
			ClockFormat: "automatic",
			TimezoneHistory: [{ Timezone: "America/New_York", ChangedAt: 1_700_000_000, ChangedBy: "sam" }],
		},
		TimezoneHistory: [{ Timezone: "America/New_York", ChangedAt: 1_700_000_000, ChangedBy: "sam" }],
		Buckets: [
			{ Id: 1, Name: "Work, mostly", Code: "WRK", Color: "#112233", Deleted: false },
			{ Id: 2, Name: "Old", Code: "OLD", Color: "#445566", Deleted: true },
		],
		Tags: [
			{ Id: 10, Name: "Focus", Code: "FOC", Color: "#abcdef" },
			{ Id: 11, Name: "Calls", Code: "CAL", Color: "#fedcba" },
		],
		Entries: [
			{ Id: 100, BucketId: 1, StartTime: 1_763_128_800, EndTime: 1_763_134_200, Description: "Line one\nline two", TagIds: [10, 11] },
			{ Id: 101, BucketId: 2, StartTime: 1_763_200_000, EndTime: 1_763_200_900, Description: "-not a formula", TagIds: [] },
		],
		Goals: [
			{
				Id: 50,
				Name: "Ship it",
				Code: "SHP",
				Color: "#00ff00",
				Favorite: true,
				Weight: "1.5",
				BucketIds: [1, 2],
				Ranges: [{ TimeType: "weekdays", Minimum: 3600, Maximum: null }],
				Periods: [{ StartTime: 1_763_128_800, EndTime: null }],
				Overrides: [{ Id: 9, Date: "2026-11-11", Minimum: 0, Maximum: 60, Reason: "Holiday" }],
			},
		],
		DashboardWidgets: [
			{ Id: 30, WidgetType: "time-activity-today", Position: 0, Config: null },
			{ Id: 31, WidgetType: "bucket-totals", Position: 1, Config: { type: "bucket-totals", monthsAgo: 2 } },
		],
		BrowserTriggers: [
			{
				Id: "6f1c2f9e-5a43-4c1e-9d3a-2b7c8e9f0a11",
				Name: "=YouTube",
				Enabled: false,
				Position: 0,
				Definition: TRIGGER_DEFINITION,
				CreatedAt: 1_763_000_000_000,
				UpdatedAt: 1_763_000_500_000,
			},
		],
	};

	const rows = (csv: string): string[] => {
		expect(csv.startsWith("﻿")).toBe(true);
		expect(csv.endsWith("\r\n")).toBe(true);
		return csv.slice(1, -2).split("\r\n");
	};

	it("writes entries with bucket and tag codes and local times beside the timestamps", () => {
		const files = buildCsvFiles(view);

		expect(rows(files["entries.csv"]!)).toEqual([
			"id,bucket_id,bucket_code,bucket_name,start_unix,end_unix,start_local,end_local,duration_seconds,duration_hours,description,tag_ids,tag_codes",
			"100,1,WRK,\"Work, mostly\",1763128800,1763134200,2025-11-14 09:00:00,2025-11-14 10:30:00,5400,1.5,\"Line one\nline two\",10;11,FOC;CAL",
			"101,2,OLD,Old,1763200000,1763200900,2025-11-15 04:46:40,2025-11-15 05:01:40,900,0.25,'-not a formula,,",
		]);
	});

	it("writes the catalog, settings and goal tables", () => {
		const files = buildCsvFiles(view);

		expect(rows(files["settings.csv"]!)).toEqual([
			"timezone,entry_fill_type,goal_percentage_calculation_type,day_completion_style,forgotten_timer_hours,clock_format",
			"America/New_York,split_time,weight_per_minute,bar,4,automatic",
		]);
		expect(rows(files["timezone_history.csv"]!)).toEqual([
			"changed_at_unix,changed_at_utc,timezone,changed_by",
			"1700000000,2023-11-14 22:13:20,America/New_York,sam",
		]);
		expect(rows(files["buckets.csv"]!)).toEqual([
			"id,code,name,color,deleted",
			"1,WRK,\"Work, mostly\",#112233,false",
			"2,OLD,Old,#445566,true",
		]);
		expect(rows(files["tags.csv"]!)).toEqual([
			"id,code,name,color",
			"10,FOC,Focus,#abcdef",
			"11,CAL,Calls,#fedcba",
		]);
		expect(rows(files["goals.csv"]!)).toEqual([
			"id,code,name,color,favorite,weight,bucket_ids,bucket_codes",
			"50,SHP,Ship it,#00ff00,true,1.5,1;2,WRK;OLD",
		]);
		expect(rows(files["goal_ranges.csv"]!)).toEqual([
			"goal_id,goal_code,time_type,minimum_seconds,maximum_seconds",
			"50,SHP,weekdays,3600,",
		]);
		expect(rows(files["goal_periods.csv"]!)).toEqual([
			"goal_id,goal_code,start_unix,end_unix,start_local,end_local",
			"50,SHP,1763128800,,2025-11-14 09:00:00,",
		]);
		expect(rows(files["goal_overrides.csv"]!)).toEqual([
			"id,goal_id,goal_code,date,minimum_seconds,maximum_seconds,reason",
			"9,50,SHP,2026-11-11,0,60,Holiday",
		]);
		expect(rows(files["dashboard_widgets.csv"]!)).toEqual([
			"id,position,widget_type,config_json",
			"30,0,time-activity-today,",
			"31,1,bucket-totals,\"{\"\"type\"\":\"\"bucket-totals\"\",\"\"monthsAgo\"\":2}\"",
		]);
		const triggerRows = rows(files["browser_triggers.csv"]!);
		expect(triggerRows[0]).toBe("id,position,name,enabled,event,created_unix_ms,updated_unix_ms,definition_json");
		// The name is user text, so it is guarded like any other; the rule
		// is JSON that reads back as the definition.
		expect(triggerRows[1]).toMatch(/^6f1c2f9e-5a43-4c1e-9d3a-2b7c8e9f0a11,0,'=YouTube,false,focus,1763000000000,1763000500000,"/);
		const json = triggerRows[1]!.slice(triggerRows[1]!.indexOf(",\"{") + 2, -1).replaceAll("\"\"", "\"");
		expect(JSON.parse(json)).toEqual(TRIGGER_DEFINITION);
	});

	it("writes header-only files for an empty account", () => {
		const files = buildCsvFiles({
			FormatVersion: 1,
			ExportedAt: NOW,
			Settings: null,
			TimezoneHistory: [],
			Buckets: [],
			Tags: [],
			Entries: [],
			Goals: [],
			DashboardWidgets: [],
			BrowserTriggers: [],
		});

		for (const content of Object.values(files)) {
			expect(rows(content)).toHaveLength(1);
		}
	});
});
