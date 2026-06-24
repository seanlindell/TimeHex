import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { DateTime } from "luxon";
import { PercentageService } from "~~/app/utils/server/services/PercentageService";
import { mockGoalService, mockSettingsRepository, mockEntryRepository } from "../helpers/mocks";
import { buildFullTimeGoal, buildEntryWithBucket } from "../helpers/fixtures";
import type { IGoalService } from "~~/app/utils/server/services/interfaces/IGoalService";
import type { ISettingsRepository } from "~~/app/utils/server/repositories/interfaces/ISettingsRepository";
import type { IEntryRepository } from "~~/app/utils/server/repositories/interfaces/IEntryRepository";
import type { Settings } from "~~/shared/types/repository/Settings";
import formatDuration from "~~/app/utils/formatDuration";

const ZONE = "America/New_York";

describe("PercentageService", () => {
	let goalService: IGoalService;
	let settingsRepository: ISettingsRepository;
	let entryRepository: IEntryRepository;
	let service: PercentageService;

	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date("2026-06-13T17:00:00.000Z")); // Saturday
		goalService = mockGoalService();
		settingsRepository = mockSettingsRepository();
		entryRepository = mockEntryRepository();
		service = new PercentageService({ goalService, settingsRepository, entryRepository });
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
	});

	const settingsWith = (calcType: Settings["goal_percentage_calculation_type"] | undefined): Settings | null =>
		calcType === undefined
			? null
			: {
					id: 1,
					user_id: 7,
					timezone_id: 1,
					entry_fill_type: "end_time",
					goal_percentage_calculation_type: calcType,
				};

	describe("calculateDayPercentageFromRange — weight_per_goal", () => {
		const date = DateTime.fromObject({ year: 2026, month: 6, day: 10 }, { zone: ZONE }); // Wednesday

		beforeEach(() => {
			vi.mocked(settingsRepository.getSettingsByUserId).mockResolvedValue(settingsWith("weight_per_goal"));
		});

		it("returns 0 with no goals", async () => {
			vi.mocked(entryRepository.getEntriesWithBucketByEndTimeRange).mockResolvedValue([]);
			vi.mocked(goalService.getActiveGoalsWithRelations).mockResolvedValue([]);

			const result = await service.calculateDayPercentageFromRange(7, date, 0, 100, false);

			expect(result).toEqual({ totalPercentage: 0, goalStatuses: [] });
		});

		it("gives full credit for a complete goal and partial credit for an under-target goal (75%)", async () => {
			vi.mocked(entryRepository.getEntriesWithBucketByEndTimeRange).mockResolvedValue([
				buildEntryWithBucket({ id: 1, time_bucket_id: 10, start_time: 0, end_time: 100 }),
				buildEntryWithBucket({ id: 2, time_bucket_id: 20, start_time: 0, end_time: 50 }),
			]);
			vi.mocked(goalService.getActiveGoalsWithRelations).mockResolvedValue([
				buildFullTimeGoal({ id: 1, weight: "1", bucketIds: [10], ranges: [{ minimum: 100, maximum: null, time_type: "all_days" }] }),
				buildFullTimeGoal({ id: 2, weight: "1", bucketIds: [20], ranges: [{ minimum: 100, maximum: 200, time_type: "all_days" }] }),
			]);

			const result = await service.calculateDayPercentageFromRange(7, date, 0, 100, false);

			// Goal 1: complete → +1 weight. Goal 2: 50/100 of the way → +0.5 weight. Denominator = 2.
			expect(result.totalPercentage).toBe(75);
			expect(result.goalStatuses).toHaveLength(2);
			expect(result.goalStatuses[0]!.status).toBe("complete");
			expect(result.goalStatuses[1]!.status).toBe("incomplete");
			expect(goalService.getActiveGoalsWithRelations).toHaveBeenCalledTimes(1);
		});

		it("penalises an over-target goal so it cancels a complete goal (0%)", async () => {
			vi.mocked(entryRepository.getEntriesWithBucketByEndTimeRange).mockResolvedValue([
				buildEntryWithBucket({ id: 1, time_bucket_id: 10, start_time: 0, end_time: 50 }),
				buildEntryWithBucket({ id: 2, time_bucket_id: 20, start_time: 0, end_time: 200 }),
			]);
			vi.mocked(goalService.getActiveGoalsWithRelations).mockResolvedValue([
				buildFullTimeGoal({ id: 1, weight: "1", bucketIds: [10], ranges: [{ minimum: 0, maximum: 100, time_type: "all_days" }] }),
				buildFullTimeGoal({ id: 2, weight: "1", bucketIds: [20], ranges: [{ minimum: 0, maximum: 100, time_type: "all_days" }] }),
			]);

			const result = await service.calculateDayPercentageFromRange(7, date, 0, 100, false);

			// Goal 1: complete → +1. Goal 2: over by 100 of a 100 max → -1. (1 - 1) / 2 = 0.
			expect(result.totalPercentage).toBe(0);
			expect(result.goalStatuses[1]!.status).toBe("over");
		});

		it("marks an incomplete goal as failed when markIncompleteAsFail is set", async () => {
			vi.mocked(entryRepository.getEntriesWithBucketByEndTimeRange).mockResolvedValue([
				buildEntryWithBucket({ id: 1, time_bucket_id: 10, start_time: 0, end_time: 50 }),
			]);
			vi.mocked(goalService.getActiveGoalsWithRelations).mockResolvedValue([
				buildFullTimeGoal({ id: 1, weight: "1", bucketIds: [10], ranges: [{ minimum: 100, maximum: 200, time_type: "all_days" }] }),
			]);

			const result = await service.calculateDayPercentageFromRange(7, date, 0, 100, true);

			expect(result.goalStatuses[0]!.status).toBe("fail");
			expect(result.goalStatuses[0]!.complete).toBe(false);
		});
	});

	describe("calculateDayPercentageFromRange — weight_per_minute", () => {
		const date = DateTime.fromObject({ year: 2026, month: 6, day: 10 }, { zone: ZONE });

		beforeEach(() => {
			vi.mocked(settingsRepository.getSettingsByUserId).mockResolvedValue(settingsWith("weight_per_minute"));
		});

		it("returns 0 with no goals", async () => {
			vi.mocked(entryRepository.getEntriesWithBucketByEndTimeRange).mockResolvedValue([]);
			vi.mocked(goalService.getActiveGoalsWithRelations).mockResolvedValue([]);

			expect((await service.calculateDayPercentageFromRange(7, date, 0, 100, false)).totalPercentage).toBe(0);
		});

		it("credits completed minutes and the partial progress of an incomplete goal (75%)", async () => {
			vi.mocked(entryRepository.getEntriesWithBucketByEndTimeRange).mockResolvedValue([
				buildEntryWithBucket({ id: 1, time_bucket_id: 10, start_time: 0, end_time: 150 }),
				buildEntryWithBucket({ id: 2, time_bucket_id: 20, start_time: 0, end_time: 50 }),
			]);
			vi.mocked(goalService.getActiveGoalsWithRelations).mockResolvedValue([
				buildFullTimeGoal({ id: 1, weight: "1", bucketIds: [10], ranges: [{ minimum: 100, maximum: 200, time_type: "all_days" }] }),
				buildFullTimeGoal({ id: 2, weight: "1", bucketIds: [20], ranges: [{ minimum: 100, maximum: 200, time_type: "all_days" }] }),
			]);

			const result = await service.calculateDayPercentageFromRange(7, date, 0, 100, false);

			// minimum target = 100 + 100 = 200. Goal 1 complete → +100, Goal 2 incomplete → +50. 150/200 = 75%.
			expect(result.totalPercentage).toBe(75);
		});

		it("subtracts the overage of an over-target goal (0%)", async () => {
			vi.mocked(entryRepository.getEntriesWithBucketByEndTimeRange).mockResolvedValue([
				buildEntryWithBucket({ id: 1, time_bucket_id: 10, start_time: 0, end_time: 100 }),
				buildEntryWithBucket({ id: 2, time_bucket_id: 20, start_time: 0, end_time: 300 }),
			]);
			vi.mocked(goalService.getActiveGoalsWithRelations).mockResolvedValue([
				buildFullTimeGoal({ id: 1, weight: "1", bucketIds: [10], ranges: [{ minimum: 100, maximum: 200, time_type: "all_days" }] }),
				buildFullTimeGoal({ id: 2, weight: "1", bucketIds: [20], ranges: [{ minimum: 100, maximum: 200, time_type: "all_days" }] }),
			]);

			const result = await service.calculateDayPercentageFromRange(7, date, 0, 100, false);

			// minimum target = 200. Goal 1 complete → +100, Goal 2 over by 100 → -100. 0/200 = 0%.
			expect(result.totalPercentage).toBe(0);
		});
	});

	describe("calculateDayPercentageFromRange — no calculation type configured", () => {
		it("returns zero and an empty breakdown", async () => {
			const date = DateTime.fromObject({ year: 2026, month: 6, day: 10 }, { zone: ZONE });
			vi.mocked(entryRepository.getEntriesWithBucketByEndTimeRange).mockResolvedValue([
				buildEntryWithBucket({ id: 1, time_bucket_id: 10, start_time: 0, end_time: 150 }),
			]);
			vi.mocked(goalService.getActiveGoalsWithRelations).mockResolvedValue([
				buildFullTimeGoal({ id: 1, bucketIds: [10], ranges: [{ minimum: 100, maximum: 200, time_type: "all_days" }] }),
			]);
			vi.mocked(settingsRepository.getSettingsByUserId).mockResolvedValue(settingsWith(undefined));

			expect(await service.calculateDayPercentageFromRange(7, date, 0, 100, false)).toEqual({
				totalPercentage: 0,
				goalStatuses: [],
			});
		});
	});

	describe("calculateDayPercentageFromRange — day-type range selection", () => {
		beforeEach(() => {
			vi.mocked(settingsRepository.getSettingsByUserId).mockResolvedValue(settingsWith("weight_per_goal"));
			vi.mocked(entryRepository.getEntriesWithBucketByEndTimeRange).mockResolvedValue([
				buildEntryWithBucket({ id: 1, time_bucket_id: 10, start_time: 0, end_time: 150 }),
			]);
		});

		it("uses the weekend range (index 1) on a Saturday for a 'weekends' goal", async () => {
			const saturday = DateTime.fromObject({ year: 2026, month: 6, day: 13 }, { zone: ZONE });
			vi.mocked(goalService.getActiveGoalsWithRelations).mockResolvedValue([
				buildFullTimeGoal({
					id: 1,
					weight: "1",
					bucketIds: [10],
					ranges: [
						{ minimum: 10, maximum: 20, time_type: "weekends" }, // weekday slot (index 0)
						{ minimum: 100, maximum: 200, time_type: "weekends" }, // weekend slot (index 1)
					],
				}),
			]);

			const result = await service.calculateDayPercentageFromRange(7, saturday, 0, 100, false);

			// 150 fits the weekend window [100,200] → complete; it would be "over" the weekday window.
			expect(result.goalStatuses[0]!.min).toBe(100);
			expect(result.goalStatuses[0]!.max).toBe(200);
			expect(result.goalStatuses[0]!.status).toBe("complete");
		});

		it("uses the weekday-indexed range for a single-day goal type", async () => {
			const saturday = DateTime.fromObject({ year: 2026, month: 6, day: 13 }, { zone: ZONE }); // weekday 6 → index 5
			const ranges = Array.from({ length: 6 }, (_, i) => ({
				minimum: i === 5 ? 100 : 10,
				maximum: i === 5 ? 200 : 20,
				time_type: "saturday" as const,
			}));
			vi.mocked(goalService.getActiveGoalsWithRelations).mockResolvedValue([
				buildFullTimeGoal({ id: 1, weight: "1", bucketIds: [10], ranges }),
			]);

			const result = await service.calculateDayPercentageFromRange(7, saturday, 0, 100, false);

			expect(result.goalStatuses[0]!.min).toBe(100);
			expect(result.goalStatuses[0]!.max).toBe(200);
			expect(result.goalStatuses[0]!.status).toBe("complete");
		});
	});

	describe("calculateDayPercentage", () => {
		it("resolves the day range and flags incomplete-as-fail for a past day", async () => {
			vi.mocked(settingsRepository.getUserTimezone).mockResolvedValue({ timezoneId: 1, timezoneName: ZONE });
			const fromRange = vi
				.spyOn(service, "calculateDayPercentageFromRange")
				.mockResolvedValue({ totalPercentage: 88, goalStatuses: [] });

			const pastDay = DateTime.fromObject({ year: 2026, month: 6, day: 1 }, { zone: ZONE });
			const result = await service.calculateDayPercentage(7, pastDay);

			expect(result).toBe(88);
			expect(fromRange).toHaveBeenCalledTimes(1);
			// Past day → incomplete goals should be marked as failed.
			expect(fromRange.mock.calls[0]![4]).toBe(true);
		});

		it("does not flag incomplete-as-fail for the current day", async () => {
			vi.mocked(settingsRepository.getUserTimezone).mockResolvedValue({ timezoneId: 1, timezoneName: ZONE });
			const fromRange = vi
				.spyOn(service, "calculateDayPercentageFromRange")
				.mockResolvedValue({ totalPercentage: 10, goalStatuses: [] });

			const today = DateTime.now().setZone(ZONE);
			await service.calculateDayPercentage(7, today);

			expect(fromRange.mock.calls[0]![4]).toBe(false);
		});
	});

	describe("getTodayPercentage", () => {
		it("delegates to calculateDayPercentage with the current day in the user's timezone", async () => {
			vi.mocked(settingsRepository.getUserTimezone).mockResolvedValue({ timezoneId: 1, timezoneName: ZONE });
			const calc = vi.spyOn(service, "calculateDayPercentage").mockResolvedValue(63);

			const result = await service.getTodayPercentage(7);

			expect(result).toBe(63);
			expect(calc).toHaveBeenCalledTimes(1);
			expect(calc.mock.calls[0]![1].toFormat("yyyy-MM-dd")).toBe(DateTime.now().setZone(ZONE).toFormat("yyyy-MM-dd"));
		});
	});

	describe("getTodayGoalStatuses", () => {
		it("returns the current day's goal breakdown, leaving incomplete goals unfailed", async () => {
			vi.mocked(settingsRepository.getUserTimezone).mockResolvedValue({ timezoneId: 1, timezoneName: ZONE });
			vi.mocked(settingsRepository.getSettingsByUserId).mockResolvedValue(settingsWith("weight_per_goal"));
			vi.mocked(entryRepository.getEntriesWithBucketByEndTimeRange).mockResolvedValue([
				buildEntryWithBucket({ id: 1, time_bucket_id: 10, start_time: 0, end_time: 50 }),
			]);
			vi.mocked(goalService.getActiveGoalsWithRelations).mockResolvedValue([
				buildFullTimeGoal({ id: 1, weight: "1", bucketIds: [10], ranges: [{ minimum: 100, maximum: 200, time_type: "all_days" }] }),
			]);

			const result = await service.getTodayGoalStatuses(7);

			expect(result).toHaveLength(1);
			// Today's range is resolved in the user's timezone and incomplete-as-fail is off,
			// so an under-target goal stays "incomplete" (Day Summary behaviour) rather than "fail".
			expect(result[0]!.status).toBe("incomplete");
			expect(result[0]!.formattedDuration).toBe(formatDuration(50));
			// The watch/percentage extras (goalId, weight) are dropped — it matches the day composite shape.
			expect(result[0]).not.toHaveProperty("goalId");
			expect(result[0]).not.toHaveProperty("weight");
		});
	});

	describe("getRecentDayPercentages", () => {
		it("returns seven formatted day percentages ending with today", async () => {
			vi.mocked(settingsRepository.getUserTimezone).mockResolvedValue({ timezoneId: 1, timezoneName: ZONE });
			const calc = vi.spyOn(service, "calculateDayPercentage").mockResolvedValue(42.7);

			const result = await service.getRecentDayPercentages(7);

			expect(result).toHaveLength(7);
			expect(calc).toHaveBeenCalledTimes(7);
			expect(result.every((d) => d.percentage === "43%")).toBe(true);
			expect(result[6]).toMatchObject({ date: "06/13", day: "Sat" });
			expect(result[0]).toMatchObject({ date: "06/07" });
		});
	});
});
