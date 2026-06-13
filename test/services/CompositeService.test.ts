import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { CompositeService } from "~~/app/utils/server/services/CompositeService";
import { mockGoalService, mockPercentageService, mockSettingsRepository, mockEntryRepository } from "../helpers/mocks";
import { buildFullTimeGoal, buildEntryWithBucket } from "../helpers/fixtures";
import type { IGoalService } from "~~/app/utils/server/services/interfaces/IGoalService";
import type { IPercentageService } from "~~/app/utils/server/services/interfaces/IPercentageService";
import type { ISettingsRepository } from "~~/app/utils/server/repositories/interfaces/ISettingsRepository";
import type { IEntryRepository } from "~~/app/utils/server/repositories/interfaces/IEntryRepository";

const ZONE = "America/New_York";

describe("CompositeService", () => {
	let goalService: IGoalService;
	let percentageService: IPercentageService;
	let settingsRepository: ISettingsRepository;
	let entryRepository: IEntryRepository;
	let service: CompositeService;

	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date("2026-06-13T17:00:00.000Z")); // Saturday
		goalService = mockGoalService();
		percentageService = mockPercentageService();
		settingsRepository = mockSettingsRepository();
		entryRepository = mockEntryRepository();
		service = new CompositeService({ goalService, percentageService, settingsRepository, entryRepository });

		vi.mocked(settingsRepository.getUserTimezone).mockResolvedValue({ timezoneId: 1, timezoneName: ZONE });
		vi.mocked(percentageService.calculateDayPercentage).mockResolvedValue(77);
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it("maps entries, builds a complete goal status, and returns the day percentage", async () => {
		vi.mocked(entryRepository.getEntriesWithBucketByEndTimeRange).mockResolvedValue([
			buildEntryWithBucket({
				id: 1,
				time_bucket_id: 10,
				start_time: 0,
				end_time: 150,
				description: "deep work",
				time_bucket_name: "Work",
				time_bucket_code: "W",
				time_bucket_color: "#f00",
			}),
		]);
		vi.mocked(goalService.getActiveGoalsWithRelations).mockResolvedValue([
			buildFullTimeGoal({ id: 1, bucketIds: [10], ranges: [{ minimum: 100, maximum: 200, time_type: "all_days" }] }),
		]);

		const result = await service.getDayComposite(7, "2026-06-13");

		expect(result.entries).toEqual([
			{
				id: 1,
				start_time: 0,
				end_time: 150,
				description: "deep work",
				time_bucket_id: 10,
				time_bucket_name: "Work",
				time_bucket_code: "W",
				time_bucket_color: "#f00",
				formatted_duration: null,
			},
		]);
		expect(result.goalStatuses).toHaveLength(1);
		expect(result.goalStatuses[0]).toMatchObject({
			status: "complete",
			complete: true,
			duration: 150,
			min: 100,
			max: 200,
			formattedDuration: "02:30",
		});
		expect(result.dayPercentage).toBe(77);

		expect(settingsRepository.getUserTimezone).toHaveBeenCalledTimes(1);
		expect(entryRepository.getEntriesWithBucketByEndTimeRange).toHaveBeenCalledTimes(1);
		expect(goalService.getActiveGoalsWithRelations).toHaveBeenCalledTimes(1);
		expect(percentageService.calculateDayPercentage).toHaveBeenCalledTimes(1);
	});

	it("marks a goal over when the duration exceeds the maximum", async () => {
		vi.mocked(entryRepository.getEntriesWithBucketByEndTimeRange).mockResolvedValue([
			buildEntryWithBucket({ id: 1, time_bucket_id: 10, start_time: 0, end_time: 300 }),
		]);
		vi.mocked(goalService.getActiveGoalsWithRelations).mockResolvedValue([
			buildFullTimeGoal({ id: 1, bucketIds: [10], ranges: [{ minimum: 100, maximum: 200, time_type: "all_days" }] }),
		]);

		const result = await service.getDayComposite(7, "2026-06-13");

		expect(result.goalStatuses[0]!.status).toBe("over");
		expect(result.goalStatuses[0]!.complete).toBe(false);
	});

	it("downgrades an incomplete goal to 'fail' for a day in the past", async () => {
		vi.mocked(entryRepository.getEntriesWithBucketByEndTimeRange).mockResolvedValue([
			buildEntryWithBucket({ id: 1, time_bucket_id: 10, start_time: 0, end_time: 50 }),
		]);
		vi.mocked(goalService.getActiveGoalsWithRelations).mockResolvedValue([
			buildFullTimeGoal({ id: 1, bucketIds: [10], ranges: [{ minimum: 100, maximum: 200, time_type: "all_days" }] }),
		]);

		const result = await service.getDayComposite(7, "2026-06-10"); // before "today" (06-13)

		expect(result.goalStatuses[0]!.status).toBe("fail");
	});

	it("keeps an incomplete goal as 'incomplete' for the current day", async () => {
		vi.mocked(entryRepository.getEntriesWithBucketByEndTimeRange).mockResolvedValue([
			buildEntryWithBucket({ id: 1, time_bucket_id: 10, start_time: 0, end_time: 50 }),
		]);
		vi.mocked(goalService.getActiveGoalsWithRelations).mockResolvedValue([
			buildFullTimeGoal({ id: 1, bucketIds: [10], ranges: [{ minimum: 100, maximum: 200, time_type: "all_days" }] }),
		]);

		const result = await service.getDayComposite(7, "2026-06-13"); // today

		expect(result.goalStatuses[0]!.status).toBe("incomplete");
	});

	it("falls back to America/New_York and still computes when the user has no timezone", async () => {
		vi.mocked(settingsRepository.getUserTimezone).mockResolvedValue(null);
		vi.mocked(entryRepository.getEntriesWithBucketByEndTimeRange).mockResolvedValue([]);
		vi.mocked(goalService.getActiveGoalsWithRelations).mockResolvedValue([]);

		const result = await service.getDayComposite(7, "2026-06-13");

		expect(result).toEqual({ entries: [], goalStatuses: [], dayPercentage: 77 });
	});
});
