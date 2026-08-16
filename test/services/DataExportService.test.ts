import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { strFromU8, unzipSync } from "fflate";
import { DataExportService } from "~~/app/utils/server/services/DataExportService";
import type { ITransactionManager } from "~~/app/utils/server/interfaces/ITransactionManager";
import type { IDataExportRepository } from "~~/app/utils/server/repositories/interfaces/IDataExportRepository";
import { mockDataExportRepository, mockTransactionManager } from "../helpers/mocks";

describe("DataExportService", () => {
	let dataExportRepository: IDataExportRepository;
	let transactionManager: ITransactionManager;
	let service: DataExportService;

	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date("2026-08-16T14:30:00.000Z"));
		dataExportRepository = mockDataExportRepository();
		transactionManager = mockTransactionManager();
		service = new DataExportService({ dataExportRepository, transactionManager });
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it("exports the user's full history with entry and goal relationships", async () => {
		vi.mocked(dataExportRepository.getEntries).mockResolvedValue([
			{
				id: 10,
				time_bucket_id: 2,
				user_id: 7,
				start_time: 100,
				end_time: 200,
				description: "Planning, \"deep work\"",
			},
		]);
		vi.mocked(dataExportRepository.getEntryTags).mockResolvedValue([
			{ id: 1, entry_id: 10, tag_id: 5 },
			{ id: 2, entry_id: 10, tag_id: 6 },
		]);
		vi.mocked(dataExportRepository.getBuckets).mockResolvedValue([
			{ id: 2, user_id: 7, name: "Work", code: "WRK", color: "#123456", deleted: true },
		]);
		vi.mocked(dataExportRepository.getTags).mockResolvedValue([
			{ id: 5, user_id: 7, name: "Focus", code: "FOC", color: "#654321" },
			{ id: 6, user_id: 7, name: "Planning", code: "PLN", color: "#abcdef" },
		]);
		vi.mocked(dataExportRepository.getGoals).mockResolvedValue([
			{
				id: 20,
				user_id: 7,
				name: "Deep work",
				code: "DEEP",
				color: "#112233",
				favorite: true,
				weight: "2.5",
				hash: "goal-version-family",
			},
		]);
		vi.mocked(dataExportRepository.getGoalBuckets).mockResolvedValue([
			{ id: 3, time_goal_id: 20, time_bucket_id: 2 },
		]);
		vi.mocked(dataExportRepository.getGoalRanges).mockResolvedValue([
			{ id: 4, time_goal_id: 20, minimum: 3600, maximum: 7200, time_type: "weekdays" },
		]);
		vi.mocked(dataExportRepository.getGoalPeriods).mockResolvedValue([
			{ id: 5, time_goal_id: 20, user_id: 7, start_time: 50, end_time: null },
		]);
		vi.mocked(dataExportRepository.getGoalOverrides).mockResolvedValue([
			{ id: 6, time_goal_id: 20, date: "2026-08-16", minimum: 1800, maximum: null, reason: "Travel day" },
		]);
		vi.mocked(dataExportRepository.getSettings).mockResolvedValue({
			username: "Sean",
			email: "sean@example.com",
			email_verified: true,
			timezone_id: 100,
			timezone_name: "America/New_York",
			entry_fill_type: "split_time",
			goal_percentage_calculation_type: "weight_per_minute",
		});
		vi.mocked(dataExportRepository.getTimezoneHistory).mockResolvedValue([
			{ id: 7, timezone_id: 100, timezone_name: "America/New_York", changed_at: 25, changed_by: "signup" },
		]);

		const result = await service.getDataExport(7);

		expect(result).toEqual({
			ExportedAt: "2026-08-16T14:30:00.000Z",
			TimeEntries: [{
				Id: 10,
				TimeBucketId: 2,
				StartTime: 100,
				EndTime: 200,
				Description: "Planning, \"deep work\"",
				TagIds: [5, 6],
			}],
			Buckets: [{ Id: 2, Name: "Work", Code: "WRK", Color: "#123456", Deleted: true }],
			Tags: [
				{ Id: 5, Name: "Focus", Code: "FOC", Color: "#654321" },
				{ Id: 6, Name: "Planning", Code: "PLN", Color: "#abcdef" },
			],
			Goals: [{
				Id: 20,
				Name: "Deep work",
				Code: "DEEP",
				Color: "#112233",
				Favorite: true,
				Weight: "2.5",
				Hash: "goal-version-family",
				BucketIds: [2],
				Ranges: [{ Id: 4, Minimum: 3600, Maximum: 7200, TimeType: "weekdays" }],
				Periods: [{ Id: 5, StartTime: 50, EndTime: null }],
				Overrides: [{ Id: 6, Date: "2026-08-16", Minimum: 1800, Maximum: null, Reason: "Travel day" }],
			}],
			Settings: {
				Username: "Sean",
				Email: "sean@example.com",
				EmailVerified: true,
				TimezoneId: 100,
				Timezone: "America/New_York",
				EntryFillType: "split_time",
				GoalPercentageCalculationType: "weight_per_minute",
			},
			TimezoneHistory: [{ Id: 7, TimezoneId: 100, Timezone: "America/New_York", ChangedAt: 25, ChangedBy: "signup" }],
		});

		for (const method of Object.values(dataExportRepository)) {
			expect(method).toHaveBeenCalledWith(7);
		}
		expect(transactionManager.run).toHaveBeenCalledWith(expect.any(Function), {
			isolationLevel: "repeatable read",
			accessMode: "read only",
		});
	});

	it("creates separate, escaped CSV files and keeps headers for empty tables", async () => {
		vi.mocked(dataExportRepository.getEntries).mockResolvedValue([
			{ id: 10, time_bucket_id: 2, user_id: 7, start_time: 100, end_time: 200, description: "=1+1" },
			{ id: 11, time_bucket_id: 2, user_id: 7, start_time: 300, end_time: 400, description: "Planning, \"deep work\"\r\ncontinued" },
			{ id: 12, time_bucket_id: 2, user_id: 7, start_time: 500, end_time: 600, description: "+SUM(A1:A2)" },
			{ id: 13, time_bucket_id: 2, user_id: 7, start_time: 700, end_time: 800, description: "-10+20" },
			{ id: 14, time_bucket_id: 2, user_id: 7, start_time: 900, end_time: 1000, description: "@handle" },
			{ id: 15, time_bucket_id: 2, user_id: 7, start_time: 1100, end_time: 1200, description: "\tTabbed" },
			{ id: 16, time_bucket_id: 2, user_id: 7, start_time: 1300, end_time: 1400, description: "\rCarriage" },
		]);
		vi.mocked(dataExportRepository.getEntryTags).mockResolvedValue([
			{ id: 1, entry_id: 10, tag_id: 5 },
		]);
		vi.mocked(dataExportRepository.getBuckets).mockResolvedValue([]);
		vi.mocked(dataExportRepository.getTags).mockResolvedValue([]);
		vi.mocked(dataExportRepository.getGoals).mockResolvedValue([]);
		vi.mocked(dataExportRepository.getGoalBuckets).mockResolvedValue([]);
		vi.mocked(dataExportRepository.getGoalRanges).mockResolvedValue([]);
		vi.mocked(dataExportRepository.getGoalPeriods).mockResolvedValue([]);
		vi.mocked(dataExportRepository.getGoalOverrides).mockResolvedValue([]);
		vi.mocked(dataExportRepository.getSettings).mockResolvedValue(null);
		vi.mocked(dataExportRepository.getTimezoneHistory).mockResolvedValue([]);

		const data = await service.getDataExport(7);
		const files = service.getCsvFiles(data);

		expect(Object.keys(files)).toEqual([
			"export_metadata.csv",
			"time_entries.csv",
			"buckets.csv",
			"tags.csv",
			"goals.csv",
			"goal_ranges.csv",
			"goal_periods.csv",
			"goal_overrides.csv",
			"settings.csv",
			"timezone_history.csv",
		]);
		expect(files["time_entries.csv"]).toContain("10,2,100,200,'=1+1,5\r\n");
		expect(files["time_entries.csv"]).toContain('11,2,300,400,"Planning, ""deep work""\r\ncontinued",\r\n');
		expect(files["time_entries.csv"]).toContain("12,2,500,600,'+SUM(A1:A2),\r\n");
		expect(files["time_entries.csv"]).toContain("13,2,700,800,'-10+20,\r\n");
		expect(files["time_entries.csv"]).toContain("14,2,900,1000,'@handle,\r\n");
		expect(files["time_entries.csv"]).toContain("15,2,1100,1200,'\tTabbed,\r\n");
		expect(files["time_entries.csv"]).toContain('16,2,1300,1400,"\'\rCarriage",\r\n');
		expect(files["buckets.csv"]).toBe("\uFEFFId,Name,Code,Color,Deleted\r\n");
		expect(files["settings.csv"]).toBe("\uFEFFUsername,Email,EmailVerified,TimezoneId,Timezone,EntryFillType,GoalPercentageCalculationType\r\n");

		// fflate's asynchronous worker callback needs real timers; ExportedAt was
		// already captured above under the fixed clock.
		vi.useRealTimers();
		const archive = unzipSync(await service.getCsvZip(data));
		expect(Object.keys(archive)).toEqual(Object.keys(files));
		for (const [filename, contents] of Object.entries(files)) {
			expect(Array.from(archive[filename]!.slice(0, 3))).toEqual([0xEF, 0xBB, 0xBF]);
			// TextDecoder consumes the BOM, so compare the decoded body separately.
			expect(strFromU8(archive[filename]!)).toBe(contents.slice(1));
		}
	});

	it("groups interleaved relationships under the correct goals", async () => {
		mockEmptyExportRows(dataExportRepository);
		vi.mocked(dataExportRepository.getGoals).mockResolvedValue([
			{ id: 20, user_id: 7, name: "One", code: "ONE", color: "#111111", favorite: false, weight: "1", hash: null },
			{ id: 21, user_id: 7, name: "Two", code: "TWO", color: "#222222", favorite: true, weight: "2", hash: "family" },
		]);
		vi.mocked(dataExportRepository.getGoalBuckets).mockResolvedValue([
			{ id: 1, time_goal_id: 21, time_bucket_id: 3 },
			{ id: 2, time_goal_id: 20, time_bucket_id: 2 },
		]);
		vi.mocked(dataExportRepository.getGoalRanges).mockResolvedValue([
			{ id: 3, time_goal_id: 21, minimum: 200, maximum: null, time_type: "weekends" },
			{ id: 4, time_goal_id: 20, minimum: 100, maximum: 300, time_type: "weekdays" },
		]);
		vi.mocked(dataExportRepository.getGoalPeriods).mockResolvedValue([
			{ id: 5, time_goal_id: 20, user_id: 7, start_time: 10, end_time: 20 },
			{ id: 6, time_goal_id: 21, user_id: 7, start_time: 30, end_time: null },
		]);
		vi.mocked(dataExportRepository.getGoalOverrides).mockResolvedValue([
			{ id: 7, time_goal_id: 21, date: "2026-08-17", minimum: null, maximum: 400, reason: "Two override" },
			{ id: 8, time_goal_id: 20, date: "2026-08-16", minimum: 50, maximum: null, reason: "One override" },
		]);

		const result = await service.getDataExport(7);

		expect(result.Goals[0]).toMatchObject({
			Id: 20,
			BucketIds: [2],
			Ranges: [{ Id: 4 }],
			Periods: [{ Id: 5 }],
			Overrides: [{ Id: 8 }],
		});
		expect(result.Goals[1]).toMatchObject({
			Id: 21,
			BucketIds: [3],
			Ranges: [{ Id: 3 }],
			Periods: [{ Id: 6 }],
			Overrides: [{ Id: 7 }],
		});
	});

	it("coalesces concurrent exports for the same user", async () => {
		mockEmptyExportRows(dataExportRepository);
		let resolveEntries!: (entries: Awaited<ReturnType<IDataExportRepository["getEntries"]>>) => void;
		vi.mocked(dataExportRepository.getEntries).mockReturnValue(new Promise((resolve) => {
			resolveEntries = resolve;
		}));

		const first = service.getDataExport(7);
		const second = service.getDataExport(7);
		resolveEntries([]);

		await expect(Promise.all([first, second])).resolves.toHaveLength(2);
		for (const method of Object.values(dataExportRepository)) {
			expect(method).toHaveBeenCalledTimes(1);
		}
		expect(transactionManager.run).toHaveBeenCalledTimes(1);
	});
});

function mockEmptyExportRows(repository: IDataExportRepository): void {
	vi.mocked(repository.getEntries).mockResolvedValue([]);
	vi.mocked(repository.getEntryTags).mockResolvedValue([]);
	vi.mocked(repository.getBuckets).mockResolvedValue([]);
	vi.mocked(repository.getTags).mockResolvedValue([]);
	vi.mocked(repository.getGoals).mockResolvedValue([]);
	vi.mocked(repository.getGoalBuckets).mockResolvedValue([]);
	vi.mocked(repository.getGoalRanges).mockResolvedValue([]);
	vi.mocked(repository.getGoalPeriods).mockResolvedValue([]);
	vi.mocked(repository.getGoalOverrides).mockResolvedValue([]);
	vi.mocked(repository.getSettings).mockResolvedValue(null);
	vi.mocked(repository.getTimezoneHistory).mockResolvedValue([]);
}
