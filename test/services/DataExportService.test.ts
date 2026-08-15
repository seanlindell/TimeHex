import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DataExportService } from "~~/app/utils/server/services/DataExportService";
import type { IDataExportRepository } from "~~/app/utils/server/repositories/interfaces/IDataExportRepository";
import type { ITransactionManager } from "~~/app/utils/server/interfaces/ITransactionManager";

describe("DataExportService", () => {
	let dataExportRepository: IDataExportRepository;
	let transactionManager: ITransactionManager;
	let service: DataExportService;

	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date("2026-08-15T14:30:00.000Z"));

		dataExportRepository = {
			getEntries: vi
				.fn()
				.mockResolvedValue([
					{
						id: 10,
						time_bucket_id: 2,
						user_id: 7,
						start_time: 100,
						end_time: 200,
						description: 'Deep, "focused" work',
					},
				]),
			getEntryTags: vi
				.fn()
				.mockResolvedValue([{ id: 90, entry_id: 10, tag_id: 4 }]),
			getBuckets: vi
				.fn()
				.mockResolvedValue([
					{
						id: 2,
						name: "Work",
						code: "WRK",
						color: "#123456",
						user_id: 7,
						deleted: true,
					},
				]),
			getTags: vi
				.fn()
				.mockResolvedValue([
					{ id: 4, name: "Focus", code: "FOC", color: "#abcdef", user_id: 7 },
				]),
			getGoals: vi
				.fn()
				.mockResolvedValue([
					{
						id: 6,
						name: "Weekly work",
						code: "WEEK",
						color: "#654321",
						user_id: 7,
						favorite: false,
						weight: "1.5",
						hash: "goal-hash",
					},
				]),
			getGoalBuckets: vi
				.fn()
				.mockResolvedValue([{ id: 30, time_goal_id: 6, time_bucket_id: 2 }]),
			getGoalRanges: vi
				.fn()
				.mockResolvedValue([
					{
						id: 31,
						time_goal_id: 6,
						minimum: 3600,
						maximum: 7200,
						time_type: "weekdays",
					},
				]),
			getGoalPeriods: vi
				.fn()
				.mockResolvedValue([
					{
						id: 32,
						time_goal_id: 6,
						user_id: 7,
						start_time: 50,
						end_time: 500,
					},
				]),
			getGoalOverrides: vi
				.fn()
				.mockResolvedValue([
					{
						id: 33,
						time_goal_id: 6,
						date: "2026-08-14",
						minimum: 0,
						maximum: null,
						reason: "Vacation",
					},
				]),
			getSettings: vi.fn().mockResolvedValue({
				id: 40,
				user_id: 7,
				timezone_id: 8,
				timezone_name: "America/New_York",
				entry_fill_type: "split_time",
				goal_percentage_calculation_type: "weight_per_minute",
			}),
			getTimezoneHistory: vi
				.fn()
				.mockResolvedValue([
					{
						id: 41,
						user_id: 7,
						timezone_id: 9,
						timezone_name: "America/Chicago",
						changed_at: 25,
						changed_by: "sean",
					},
				]),
		};

		transactionManager = {
			run: vi.fn(async (work: () => Promise<unknown>) => await work()) as ITransactionManager["run"],
		};
		service = new DataExportService({ dataExportRepository, transactionManager });
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it("exports every owned entity and its historical relationships as JSON", async () => {
		const result = await service.exportData(7, "json");

		expect(result).toEqual({
			ContentType: "application/json; charset=utf-8",
			FileName: "timehex-export-2026-08-15.json",
			Content: JSON.stringify({
				ExportedAt: "2026-08-15T14:30:00.000Z",
				Entries: [
					{
						Id: 10,
						BucketId: 2,
						StartTime: 100,
						EndTime: 200,
						Description: 'Deep, "focused" work',
						TagIds: [4],
					},
				],
				Buckets: [
					{ Id: 2, Name: "Work", Code: "WRK", Color: "#123456", Deleted: true },
				],
				Tags: [{ Id: 4, Name: "Focus", Code: "FOC", Color: "#abcdef" }],
				Goals: [
					{
						Id: 6,
						Name: "Weekly work",
						Code: "WEEK",
						Color: "#654321",
						Favorite: false,
						Weight: "1.5",
						Hash: "goal-hash",
						BucketIds: [2],
						Ranges: [
							{ Id: 31, Minimum: 3600, Maximum: 7200, TimeType: "weekdays" },
						],
						Periods: [{ Id: 32, StartTime: 50, EndTime: 500 }],
						Overrides: [
							{
								Id: 33,
								Date: "2026-08-14",
								Minimum: 0,
								Maximum: null,
								Reason: "Vacation",
							},
						],
					},
				],
				Settings: {
					TimezoneId: 8,
					TimezoneName: "America/New_York",
					EntryFillType: "split_time",
					GoalPercentageCalculationType: "weight_per_minute",
					TimezoneHistory: [
						{
							TimezoneId: 9,
							TimezoneName: "America/Chicago",
							ChangedAt: 25,
							ChangedBy: "sean",
						},
					],
				},
			}),
		});

		for (const method of Object.values(dataExportRepository)) {
			expect(method).toHaveBeenCalledWith(7);
		}
	});

	it("exports the same complete data as CSV and escapes nested and quoted values", async () => {
		const result = await service.exportData(7, "csv");

		expect(result.ContentType).toBe("text/csv; charset=utf-8");
		expect(result.FileName).toBe("timehex-export-2026-08-15.csv");
		expect(result.Content).toContain(
			"RecordType,Id,Name,Code,Color,Deleted,BucketId,StartTime,EndTime,Description,TagIds,Favorite,Weight,Hash,BucketIds,Ranges,Periods,Overrides,TimezoneId,TimezoneName,EntryFillType,GoalPercentageCalculationType,TimezoneHistory",
		);
		expect(result.Content).toContain(
			'Entry,10,,,,,2,100,200,"Deep, ""focused"" work",[4]',
		);
		expect(result.Content).toContain("Bucket,2,Work,WRK,#123456,true");
		expect(result.Content).toContain("Tag,4,Focus,FOC,#abcdef");
		expect(result.Content).toContain(
			'Goal,6,Weekly work,WEEK,#654321,,,,,,,false,1.5,goal-hash,[2],"[{""Id"":31',
		);
		expect(result.Content).toContain("Settings");
		expect(result.Content).toContain(
			"America/New_York,split_time,weight_per_minute",
		);
		expect(result.Content).toContain(
			'"[{""TimezoneId"":9,""TimezoneName"":""America/Chicago""',
		);
	});

	it("prevents formulas in user-controlled CSV cells", async () => {
		vi.mocked(dataExportRepository.getEntries).mockResolvedValue([
			{
				id: 10,
				time_bucket_id: 2,
				user_id: 7,
				start_time: 100,
				end_time: 200,
				description: "=SUM(A1:A2)",
			},
			{
				id: 11,
				time_bucket_id: 2,
				user_id: 7,
				start_time: 200,
				end_time: 300,
				description: "+cmd|' /C calc'!A0",
			},
			{
				id: 12,
				time_bucket_id: 2,
				user_id: 7,
				start_time: 300,
				end_time: 400,
				description: "-2+3",
			},
			{
				id: 13,
				time_bucket_id: 2,
				user_id: 7,
				start_time: 400,
				end_time: 500,
				description: "@SUM(A1:A2)",
			},
		]);

		const result = await service.exportData(7, "csv");
		const entryDescriptions = result.Content.split("\n")
			.filter((row) => row.startsWith("Entry,"))
			.map((row) => row.split(",")[9]);

		expect(entryDescriptions).toEqual([
			"'=SUM(A1:A2)",
			"'+cmd|' /C calc'!A0",
			"'-2+3",
			"'@SUM(A1:A2)",
		]);
	});

	it("prevents formulas after leading tabs and carriage returns in CSV cells", async () => {
		const descriptions = [
			"\t=1",
			"\t+1",
			"\t-1",
			"\t@SUM(A1)",
			"\r=1",
			"\r+1",
			"\r-1",
			"\r@SUM(A1)",
			"\n=1",
			"\n+1",
			"\n-1",
			"\n@SUM(A1)",
		];
		vi.mocked(dataExportRepository.getEntries).mockResolvedValue(
			descriptions.map((description, index) => ({
				id: 10 + index,
				time_bucket_id: 2,
				user_id: 7,
				start_time: 100 + index,
				end_time: 200 + index,
				description,
			})),
		);

		const result = await service.exportData(7, "csv");

		for (const description of descriptions.slice(0, 4)) {
			expect(result.Content).toContain(`,'${description},`);
		}
		for (const description of descriptions.slice(4)) {
			expect(result.Content).toContain(`,"'${description}",`);
		}
	});

	it("indexes tags by entry ID before mapping entries", async () => {
		vi.mocked(dataExportRepository.getEntries).mockResolvedValue([
			{
				id: 10,
				time_bucket_id: 2,
				user_id: 7,
				start_time: 100,
				end_time: 200,
				description: null,
			},
			{
				id: 11,
				time_bucket_id: 2,
				user_id: 7,
				start_time: 200,
				end_time: 300,
				description: null,
			},
		]);
		const entryTags = [
			{ id: 90, entry_id: 10, tag_id: 4 },
			{ id: 91, entry_id: 11, tag_id: 5 },
			{ id: 92, entry_id: 10, tag_id: 6 },
		];
		const filterSpy = vi.spyOn(entryTags, "filter");
		vi.mocked(dataExportRepository.getEntryTags).mockResolvedValue(entryTags);

		const result = await service.exportData(7, "json");

		expect(filterSpy).not.toHaveBeenCalled();
		expect(JSON.parse(result.Content).Entries).toMatchObject([
			{ Id: 10, TagIds: [4, 6] },
			{ Id: 11, TagIds: [5] },
		]);
	});

	it("indexes goal relationships by goal ID before mapping goals", async () => {
		vi.mocked(dataExportRepository.getGoals).mockResolvedValue([
			{
				id: 6,
				name: "Weekly work",
				code: "WEEK",
				color: "#654321",
				user_id: 7,
				favorite: false,
				weight: "1.5",
				hash: "goal-hash",
			},
			{
				id: 7,
				name: "Rest",
				code: "REST",
				color: "#112233",
				user_id: 7,
				favorite: true,
				weight: "2",
				hash: "rest-hash",
			},
		]);
		const goalBuckets = [
			{ id: 30, time_goal_id: 6, time_bucket_id: 2 },
			{ id: 34, time_goal_id: 7, time_bucket_id: 3 },
			{ id: 35, time_goal_id: 6, time_bucket_id: 4 },
		];
		const goalRanges = [
			{
				id: 31,
				time_goal_id: 6,
				minimum: 3600,
				maximum: 7200,
				time_type: "weekdays" as const,
			},
			{
				id: 36,
				time_goal_id: 7,
				minimum: 1800,
				maximum: null,
				time_type: "weekends" as const,
			},
		];
		const goalPeriods = [
			{ id: 32, time_goal_id: 6, user_id: 7, start_time: 50, end_time: 500 },
			{ id: 37, time_goal_id: 7, user_id: 7, start_time: 600, end_time: 900 },
		];
		const goalOverrides = [
			{
				id: 33,
				time_goal_id: 6,
				date: "2026-08-14",
				minimum: 0,
				maximum: null,
				reason: "Vacation",
			},
			{
				id: 38,
				time_goal_id: 7,
				date: "2026-08-16",
				minimum: 1200,
				maximum: 2400,
				reason: "Recovery",
			},
		];
		const filterSpies = [goalBuckets, goalRanges, goalPeriods, goalOverrides].map(
			(rows) => vi.spyOn(rows, "filter"),
		);
		vi.mocked(dataExportRepository.getGoalBuckets).mockResolvedValue(goalBuckets);
		vi.mocked(dataExportRepository.getGoalRanges).mockResolvedValue(goalRanges);
		vi.mocked(dataExportRepository.getGoalPeriods).mockResolvedValue(goalPeriods);
		vi.mocked(dataExportRepository.getGoalOverrides).mockResolvedValue(goalOverrides);

		const result = await service.exportData(7, "json");

		for (const filterSpy of filterSpies) {
			expect(filterSpy).not.toHaveBeenCalled();
		}
		expect(JSON.parse(result.Content).Goals).toMatchObject([
			{
				Id: 6,
				BucketIds: [2, 4],
				Ranges: [
					{ Id: 31, Minimum: 3600, Maximum: 7200, TimeType: "weekdays" },
				],
				Periods: [{ Id: 32, StartTime: 50, EndTime: 500 }],
				Overrides: [
					{
						Id: 33,
						Date: "2026-08-14",
						Minimum: 0,
						Maximum: null,
						Reason: "Vacation",
					},
				],
			},
			{
				Id: 7,
				BucketIds: [3],
				Ranges: [
					{ Id: 36, Minimum: 1800, Maximum: null, TimeType: "weekends" },
				],
				Periods: [{ Id: 37, StartTime: 600, EndTime: 900 }],
				Overrides: [
					{
						Id: 38,
						Date: "2026-08-16",
						Minimum: 1200,
						Maximum: 2400,
						Reason: "Recovery",
					},
				],
			},
		]);
	});

	it("performs all export reads in one repeatable-read transaction", async () => {
		const repositoryMethods = Object.values(dataExportRepository);
		vi.mocked(transactionManager.run).mockImplementation(async (work) => {
			for (const method of repositoryMethods) {
				expect(method).not.toHaveBeenCalled();
			}

			const result = await work();

			for (const method of repositoryMethods) {
				expect(method).toHaveBeenCalledTimes(1);
			}
			return result;
		});

		await service.exportData(7, "json");

		expect(transactionManager.run).toHaveBeenCalledOnce();
		expect(transactionManager.run).toHaveBeenCalledWith(expect.any(Function), {
			isolationLevel: "repeatable read",
		});
	});

	it("retains an explicit null settings value when no settings row exists", async () => {
		vi.mocked(dataExportRepository.getSettings).mockResolvedValue(null);

		const result = await service.exportData(7, "json");

		expect(JSON.parse(result.Content).Settings).toBeNull();
	});
});
