import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { DateTime } from "luxon";
import { PercentageService } from "~~/app/utils/server/services/PercentageService";
import { mockGoalService, mockSettingsRepository, mockEntryRepository, mockFlowRepository, mockGoalOverrideRepository, mockTransactionManager } from "../helpers/mocks";
import { buildFullTimeGoal, buildEntryWithBucket, buildGoalOverride } from "../helpers/fixtures";
import type { IGoalService } from "~~/app/utils/server/services/interfaces/IGoalService";
import type { ISettingsRepository } from "~~/app/utils/server/repositories/interfaces/ISettingsRepository";
import type { IEntryRepository } from "~~/app/utils/server/repositories/interfaces/IEntryRepository";
import type { IFlowRepository } from "~~/app/utils/server/repositories/interfaces/IFlowRepository";
import type { IGoalOverrideRepository } from "~~/app/utils/server/repositories/interfaces/IGoalOverrideRepository";
import type { Settings } from "~~/shared/types/repository/Settings";
import formatDuration from "~~/app/utils/formatDuration";

const ZONE = "America/New_York";

describe("PercentageService", () => {
	let goalService: IGoalService;
	let settingsRepository: ISettingsRepository;
	let entryRepository: IEntryRepository;
	let flowRepository: IFlowRepository;
	let goalOverrideRepository: IGoalOverrideRepository;
	let service: PercentageService;

	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date("2026-06-13T17:00:00.000Z")); // Saturday
		goalService = mockGoalService();
		settingsRepository = mockSettingsRepository();
		entryRepository = mockEntryRepository();
		flowRepository = mockFlowRepository();
		goalOverrideRepository = mockGoalOverrideRepository();
		service = new PercentageService({ goalService, settingsRepository, entryRepository, flowRepository, goalOverrideRepository, transactionManager: mockTransactionManager() });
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
			vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([]);
			vi.mocked(goalService.getActiveGoalsWithRelations).mockResolvedValue([]);

			const result = await service.calculateDayPercentageFromRange(7, date, 0, 1000, false);

			expect(result).toEqual({ totalPercentage: 0, goalStatuses: [] });
		});

		it("gives full credit for a complete goal and partial credit for an under-target goal (75%)", async () => {
			vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([
				buildEntryWithBucket({ id: 1, time_bucket_id: 10, start_time: 0, end_time: 100 }),
				buildEntryWithBucket({ id: 2, time_bucket_id: 20, start_time: 0, end_time: 50 }),
			]);
			vi.mocked(goalService.getActiveGoalsWithRelations).mockResolvedValue([
				buildFullTimeGoal({ id: 1, weight: "1", bucketIds: [10], ranges: [{ minimum: 100, maximum: null, time_type: "all_days" }] }),
				buildFullTimeGoal({ id: 2, weight: "1", bucketIds: [20], ranges: [{ minimum: 100, maximum: 200, time_type: "all_days" }] }),
			]);

			const result = await service.calculateDayPercentageFromRange(7, date, 0, 1000, false);

			// Goal 1: complete → +1 weight. Goal 2: 50/100 of the way → +0.5 weight. Denominator = 2.
			expect(result.totalPercentage).toBe(75);
			expect(result.goalStatuses).toHaveLength(2);
			expect(result.goalStatuses[0]!.status).toBe("complete");
			expect(result.goalStatuses[1]!.status).toBe("incomplete");
			expect(goalService.getActiveGoalsWithRelations).toHaveBeenCalledTimes(1);
		});

		it("penalises an over-target goal so it cancels a complete goal (0%)", async () => {
			vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([
				buildEntryWithBucket({ id: 1, time_bucket_id: 10, start_time: 0, end_time: 50 }),
				buildEntryWithBucket({ id: 2, time_bucket_id: 20, start_time: 0, end_time: 200 }),
			]);
			vi.mocked(goalService.getActiveGoalsWithRelations).mockResolvedValue([
				buildFullTimeGoal({ id: 1, weight: "1", bucketIds: [10], ranges: [{ minimum: 0, maximum: 100, time_type: "all_days" }] }),
				buildFullTimeGoal({ id: 2, weight: "1", bucketIds: [20], ranges: [{ minimum: 0, maximum: 100, time_type: "all_days" }] }),
			]);

			const result = await service.calculateDayPercentageFromRange(7, date, 0, 1000, false);

			// Goal 1: complete → +1. Goal 2: over by 100 of a 100 max → -1. (1 - 1) / 2 = 0.
			expect(result.totalPercentage).toBe(0);
			expect(result.goalStatuses[1]!.status).toBe("over");
		});

		it("marks an incomplete goal as failed when markIncompleteAsFail is set", async () => {
			vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([
				buildEntryWithBucket({ id: 1, time_bucket_id: 10, start_time: 0, end_time: 50 }),
			]);
			vi.mocked(goalService.getActiveGoalsWithRelations).mockResolvedValue([
				buildFullTimeGoal({ id: 1, weight: "1", bucketIds: [10], ranges: [{ minimum: 100, maximum: 200, time_type: "all_days" }] }),
			]);

			const result = await service.calculateDayPercentageFromRange(7, date, 0, 1000, true);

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
			vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([]);
			vi.mocked(goalService.getActiveGoalsWithRelations).mockResolvedValue([]);

			expect((await service.calculateDayPercentageFromRange(7, date, 0, 1000, false)).totalPercentage).toBe(0);
		});

		it("credits completed minutes and the partial progress of an incomplete goal (75%)", async () => {
			vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([
				buildEntryWithBucket({ id: 1, time_bucket_id: 10, start_time: 0, end_time: 150 }),
				buildEntryWithBucket({ id: 2, time_bucket_id: 20, start_time: 0, end_time: 50 }),
			]);
			vi.mocked(goalService.getActiveGoalsWithRelations).mockResolvedValue([
				buildFullTimeGoal({ id: 1, weight: "1", bucketIds: [10], ranges: [{ minimum: 100, maximum: 200, time_type: "all_days" }] }),
				buildFullTimeGoal({ id: 2, weight: "1", bucketIds: [20], ranges: [{ minimum: 100, maximum: 200, time_type: "all_days" }] }),
			]);

			const result = await service.calculateDayPercentageFromRange(7, date, 0, 1000, false);

			// minimum target = 100 + 100 = 200. Goal 1 complete → +100, Goal 2 incomplete → +50. 150/200 = 75%.
			expect(result.totalPercentage).toBe(75);
		});

		it("subtracts the overage of an over-target goal (0%)", async () => {
			vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([
				buildEntryWithBucket({ id: 1, time_bucket_id: 10, start_time: 0, end_time: 100 }),
				buildEntryWithBucket({ id: 2, time_bucket_id: 20, start_time: 0, end_time: 300 }),
			]);
			vi.mocked(goalService.getActiveGoalsWithRelations).mockResolvedValue([
				buildFullTimeGoal({ id: 1, weight: "1", bucketIds: [10], ranges: [{ minimum: 100, maximum: 200, time_type: "all_days" }] }),
				buildFullTimeGoal({ id: 2, weight: "1", bucketIds: [20], ranges: [{ minimum: 100, maximum: 200, time_type: "all_days" }] }),
			]);

			const result = await service.calculateDayPercentageFromRange(7, date, 0, 1000, false);

			// minimum target = 200. Goal 1 complete → +100, Goal 2 over by 100 → -100. 0/200 = 0%.
			expect(result.totalPercentage).toBe(0);
		});
	});

	describe("calculateDayPercentageFromRange — no calculation type configured", () => {
		it("returns zero and an empty breakdown", async () => {
			const date = DateTime.fromObject({ year: 2026, month: 6, day: 10 }, { zone: ZONE });
			vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([
				buildEntryWithBucket({ id: 1, time_bucket_id: 10, start_time: 0, end_time: 150 }),
			]);
			vi.mocked(goalService.getActiveGoalsWithRelations).mockResolvedValue([
				buildFullTimeGoal({ id: 1, bucketIds: [10], ranges: [{ minimum: 100, maximum: 200, time_type: "all_days" }] }),
			]);
			vi.mocked(settingsRepository.getSettingsByUserId).mockResolvedValue(settingsWith(undefined));

			expect(await service.calculateDayPercentageFromRange(7, date, 0, 1000, false)).toEqual({
				totalPercentage: 0,
				goalStatuses: [],
			});
		});
	});

	describe("calculateDayPercentageFromRange — day-type range selection", () => {
		beforeEach(() => {
			vi.mocked(settingsRepository.getSettingsByUserId).mockResolvedValue(settingsWith("weight_per_goal"));
			vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([
				buildEntryWithBucket({ id: 1, time_bucket_id: 10, start_time: 0, end_time: 150 }),
			]);
		});

		it("uses the range labeled weekends on a Saturday", async () => {
			const saturday = DateTime.fromObject({ year: 2026, month: 6, day: 13 }, { zone: ZONE });
			vi.mocked(goalService.getActiveGoalsWithRelations).mockResolvedValue([
				buildFullTimeGoal({
					id: 1,
					weight: "1",
					bucketIds: [10],
					ranges: [
						{ minimum: 10, maximum: 20, time_type: "weekdays" }, // weekday
						{ minimum: 100, maximum: 200, time_type: "weekends" }, // weekend slot (index 1)
					],
				}),
			]);

			const result = await service.calculateDayPercentageFromRange(7, saturday, 0, 1000, false);

			// 150 fits the weekend window [100,200] → complete; it would be "over" the weekday window.
			expect(result.goalStatuses[0]!.min).toBe(100);
			expect(result.goalStatuses[0]!.max).toBe(200);
			expect(result.goalStatuses[0]!.status).toBe("complete");
		});

		it("uses the weekday label for a single-day goal type", async () => {
			const saturday = DateTime.fromObject({ year: 2026, month: 6, day: 13 }, { zone: ZONE }); // weekday 6 → index 5
			const ranges = Array.from({ length: 6 }, (_, i) => ({
				minimum: i === 5 ? 100 : 10,
				maximum: i === 5 ? 200 : 20,
				time_type: (["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] as const)[i]!,
			}));
			vi.mocked(goalService.getActiveGoalsWithRelations).mockResolvedValue([
				buildFullTimeGoal({ id: 1, weight: "1", bucketIds: [10], ranges }),
			]);

			const result = await service.calculateDayPercentageFromRange(7, saturday, 0, 1000, false);

			expect(result.goalStatuses[0]!.min).toBe(100);
			expect(result.goalStatuses[0]!.max).toBe(200);
			expect(result.goalStatuses[0]!.status).toBe("complete");
		});
	});

	describe("calculateDayPercentageFromRange — goal overrides", () => {
		const date = DateTime.fromObject({ year: 2026, month: 6, day: 10 }, { zone: ZONE }); // Wednesday

		beforeEach(() => {
			vi.mocked(settingsRepository.getSettingsByUserId).mockResolvedValue(settingsWith("weight_per_goal"));
			vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([
				buildEntryWithBucket({ id: 1, time_bucket_id: 10, start_time: 0, end_time: 50 }),
			]);
			vi.mocked(goalService.getActiveGoalsWithRelations).mockResolvedValue([
				buildFullTimeGoal({ id: 1, weight: "1", bucketIds: [10], ranges: [{ minimum: 100, maximum: 200, time_type: "all_days" }] }),
			]);
		});

		it("uses the override's window in place of the goal range and surfaces the override", async () => {
			// 50s logged would be "incomplete" against the goal's [100, 200] range, but
			// the day's override lowers the window to [0, 60] → complete.
			vi.mocked(goalOverrideRepository.getOverridesByGoalIdsAndDate).mockResolvedValue([
				buildGoalOverride({ id: 9, time_goal_id: 1, date: "2026-06-10", minimum: 0, maximum: 60, reason: "Sick day" }),
			]);

			const result = await service.calculateDayPercentageFromRange(7, date, 0, 1000, false);

			expect(goalOverrideRepository.getOverridesByGoalIdsAndDate).toHaveBeenCalledWith([1], "2026-06-10");
			expect(result.goalStatuses[0]).toMatchObject({
				min: 0,
				max: 60,
				status: "complete",
				complete: true,
				overrideId: 9,
				overrideReason: "Sick day",
			});
			expect(result.totalPercentage).toBe(100);
		});

		it("applies a null override window as an unconstrained goal", async () => {
			vi.mocked(goalOverrideRepository.getOverridesByGoalIdsAndDate).mockResolvedValue([
				buildGoalOverride({ id: 9, time_goal_id: 1, minimum: null, maximum: null }),
			]);

			const result = await service.calculateDayPercentageFromRange(7, date, 0, 1000, false);

			expect(result.goalStatuses[0]).toMatchObject({ min: null, max: null, status: "complete" });
		});

		it("leaves goals without an override on their normal range", async () => {
			vi.mocked(goalOverrideRepository.getOverridesByGoalIdsAndDate).mockResolvedValue([
				buildGoalOverride({ id: 9, time_goal_id: 999, minimum: 0, maximum: 60 }),
			]);

			const result = await service.calculateDayPercentageFromRange(7, date, 0, 1000, false);

			expect(result.goalStatuses[0]).toMatchObject({
				min: 100,
				max: 200,
				status: "incomplete",
				overrideId: null,
				overrideReason: null,
			});
		});
	});

	describe("calculateDayPercentageFromRange — goal added/updated flag", () => {
		const date = DateTime.fromObject({ year: 2026, month: 6, day: 10 }, { zone: ZONE });

		beforeEach(() => {
			vi.mocked(settingsRepository.getSettingsByUserId).mockResolvedValue(settingsWith("weight_per_goal"));
			vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([]);
		});

		it("flags a goal whose active period starts within the day", async () => {
			vi.mocked(goalService.getActiveGoalsWithRelations).mockResolvedValue([
				buildFullTimeGoal({ id: 1, bucketIds: [10], periodStart: 1500 }),
			]);

			const result = await service.calculateDayPercentageFromRange(7, date, 1000, 2000, false);

			expect(result.goalStatuses[0]!.goalAddedUpdated).toBe(true);
		});

		it("does not flag a goal whose period started before the day", async () => {
			vi.mocked(goalService.getActiveGoalsWithRelations).mockResolvedValue([
				buildFullTimeGoal({ id: 1, bucketIds: [10], periodStart: 500 }),
			]);

			const result = await service.calculateDayPercentageFromRange(7, date, 1000, 2000, false);

			expect(result.goalStatuses[0]!.goalAddedUpdated).toBe(false);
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
			// 09:00 to 09:00:50 today in New York (system time is 13:00 there).
			const nine = DateTime.fromObject({ year: 2026, month: 6, day: 13, hour: 9 }, { zone: ZONE }).toSeconds();
			vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([
				buildEntryWithBucket({ id: 1, time_bucket_id: 10, start_time: nine, end_time: nine + 50 }),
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
			expect(result[0]!.goalId).toBe(1);
			// The percentage-internal weight is dropped — it matches the day composite shape.
			expect(result[0]).not.toHaveProperty("weight");
		});
	});

	describe("getTodayGoalCompletionSeries", () => {
		// System time is 2026-06-13T17:00:00Z → 13:00 in New York (EDT, UTC-4).
		const dayStart = DateTime.fromObject({ year: 2026, month: 6, day: 13 }, { zone: ZONE }).startOf("day");
		const at = (hours: number) => dayStart.plus({ hours }).toSeconds();
		const find = (series: { Time: string; Completion: number }[], time: string) =>
			series.find((p) => p.Time === time)!;

		beforeEach(() => {
			vi.mocked(settingsRepository.getUserTimezone).mockResolvedValue({ timezoneId: 1, timezoneName: ZONE });
			vi.mocked(settingsRepository.getSettingsByUserId).mockResolvedValue(settingsWith("weight_per_goal"));
		});

		it("samples from the start of the day to now, one point per minute", async () => {
			vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([]);
			vi.mocked(goalService.getActiveGoalsWithRelations).mockResolvedValue([]);

			const series = await service.getTodayGoalCompletionSeries(7);

			// 00:00 through 13:00 inclusive (13h × 60 = 780 minute samples + the final "now" point).
			expect(series).toHaveLength(781);
			expect(series[0]!.Time).toBe("00:00");
			expect(series.at(-1)!.Time).toBe("13:00");
			expect(series.every((p) => p.Completion === 0)).toBe(true);
		});

		it("grows the completion line linearly across a contributing entry's span", async () => {
			// One goal (min 1h, max 2h) fed by a single 08:00–12:00 entry.
			vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([
				buildEntryWithBucket({ id: 1, time_bucket_id: 10, start_time: at(8), end_time: at(12) }),
			]);
			vi.mocked(goalService.getActiveGoalsWithRelations).mockResolvedValue([
				buildFullTimeGoal({ id: 1, weight: "1", bucketIds: [10], ranges: [{ minimum: 3600, maximum: 7200, time_type: "all_days" }] }),
			]);

			const series = await service.getTodayGoalCompletionSeries(7);

			expect(find(series, "07:59").Completion).toBe(0); // before the entry starts
			expect(find(series, "08:30").Completion).toBe(50); // 30m of a 60m minimum
			expect(find(series, "09:00").Completion).toBe(100); // minimum reached → complete
			expect(find(series, "09:30").Completion).toBe(100); // still within [min, max]
		});

		it("spikes down the moment a capped goal exceeds its maximum, then trends negative", async () => {
			vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([
				buildEntryWithBucket({ id: 1, time_bucket_id: 10, start_time: at(8), end_time: at(12) }),
			]);
			vi.mocked(goalService.getActiveGoalsWithRelations).mockResolvedValue([
				buildFullTimeGoal({ id: 1, weight: "1", bucketIds: [10], ranges: [{ minimum: 3600, maximum: 7200, time_type: "all_days" }] }),
			]);

			const series = await service.getTodayGoalCompletionSeries(7);

			// At 10:00 the goal has logged exactly its 2h max → still complete (100%).
			expect(find(series, "10:00").Completion).toBe(100);
			// One minute later it is 60s over → an immediate drop from 100% to just below zero.
			expect(find(series, "10:01").Completion).toBe(-0.83); // -(60 / 7200) × 100
			// From there it keeps falling linearly with the overage.
			expect(find(series, "11:00").Completion).toBe(-50); // 1h over a 2h max
		});

		it("folds the currently running flow in as a still-growing entry ending now", async () => {
			// No logged entries, but a flow on the goal's bucket has been running since 12:00.
			vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([]);
			vi.mocked(flowRepository.getCurrentFlow).mockResolvedValue({
				id: 1,
				user_id: 7,
				time_bucket_id: 10,
				description: null,
				start_time: at(12),
			});
			vi.mocked(goalService.getActiveGoalsWithRelations).mockResolvedValue([
				buildFullTimeGoal({ id: 1, weight: "1", bucketIds: [10], ranges: [{ minimum: 3600, maximum: null, time_type: "all_days" }] }),
			]);

			const series = await service.getTodayGoalCompletionSeries(7);

			expect(find(series, "11:59").Completion).toBe(0); // before the flow started
			expect(find(series, "12:30").Completion).toBe(50); // 30m of the 60m minimum, logged live
			// By "now" (13:00) the flow has run a full hour → minimum met → complete.
			expect(series.at(-1)!.Completion).toBe(100);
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
