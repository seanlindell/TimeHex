import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { DateTime } from "luxon";
import { PercentageService } from "~~/app/utils/server/services/PercentageService";
import { TimezoneTimeline } from "~~/app/utils/server/services/timezoneTimeline";
import { mockGoalService, mockSettingsRepository, mockEntryRepository, mockFlowRepository, mockGoalOverrideRepository, mockTimezoneService, mockTransactionManager } from "../helpers/mocks";
import { buildFullTimeGoal, buildEntryWithBucket, buildGoalOverride } from "../helpers/fixtures";
import type { IGoalService } from "~~/app/utils/server/services/interfaces/IGoalService";
import type { ISettingsRepository } from "~~/app/utils/server/repositories/interfaces/ISettingsRepository";
import type { IEntryRepository } from "~~/app/utils/server/repositories/interfaces/IEntryRepository";
import type { IFlowRepository } from "~~/app/utils/server/repositories/interfaces/IFlowRepository";
import type { IGoalOverrideRepository } from "~~/app/utils/server/repositories/interfaces/IGoalOverrideRepository";
import type { ITimezoneService } from "~~/app/utils/server/services/interfaces/ITimezoneService";
import type { Settings } from "~~/shared/types/repository/Settings";
import formatDuration from "~~/app/utils/formatDuration";

const ZONE = "America/New_York";

describe("PercentageService", () => {
	let goalService: IGoalService;
	let settingsRepository: ISettingsRepository;
	let entryRepository: IEntryRepository;
	let flowRepository: IFlowRepository;
	let goalOverrideRepository: IGoalOverrideRepository;
	let timezoneService: ITimezoneService;
	let service: PercentageService;

	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date("2026-06-13T17:00:00.000Z")); // Saturday
		goalService = mockGoalService();
		settingsRepository = mockSettingsRepository();
		entryRepository = mockEntryRepository();
		flowRepository = mockFlowRepository();
		goalOverrideRepository = mockGoalOverrideRepository();
		timezoneService = mockTimezoneService();
		vi.mocked(timezoneService.getTimeline).mockResolvedValue(new TimezoneTimeline([], ZONE));
		service = new PercentageService({ goalService, settingsRepository, entryRepository, flowRepository, goalOverrideRepository, timezoneService, transactionManager: mockTransactionManager() });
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
		it("resolves the day range from timezone history and flags incomplete-as-fail for a past day", async () => {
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
			const fromRange = vi
				.spyOn(service, "calculateDayPercentageFromRange")
				.mockResolvedValue({ totalPercentage: 10, goalStatuses: [] });

			const today = DateTime.now().setZone(ZONE);
			await service.calculateDayPercentage(7, today);

			expect(fromRange.mock.calls[0]![4]).toBe(false);
		});

		it("returns 0 with empty statuses for a skipped date", async () => {
			const result = await service.calculateDayPercentageFromRange(7, DateTime.fromISO("2026-11-10", { zone: "utc" }), 1000, 1000, true);
			expect(result).toEqual({ totalPercentage: 0, goalStatuses: [] });
			expect(entryRepository.getEntriesWithBucketOverlappingRange).not.toHaveBeenCalled();
		});
	});

	describe("getTodayPercentage", () => {
		it("computes today's percentage from the account's timezone timeline in one timeline read", async () => {
			const fromRange = vi
				.spyOn(service, "calculateDayPercentageFromRange")
				.mockResolvedValue({ totalPercentage: 63, goalStatuses: [] });

			const result = await service.getTodayPercentage(7);

			expect(result).toBe(63);
			expect(timezoneService.getTimeline).toHaveBeenCalledTimes(1);
			expect(fromRange).toHaveBeenCalledTimes(1);
			expect(fromRange.mock.calls[0]![1].toISODate()).toBe("2026-06-13");
			expect(fromRange.mock.calls[0]![4]).toBe(false);
		});
	});

	describe("getTodayGoalStatuses", () => {
		it("returns the current day's goal breakdown, leaving incomplete goals unfailed", async () => {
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
			vi.mocked(settingsRepository.getSettingsByUserId).mockResolvedValue(settingsWith("weight_per_goal"));
		});

		it("lets other requests run during sampling and keeps the original end time", async () => {
			vi.useRealTimers();
			vi.useFakeTimers({ toFake: ["Date"] });
			vi.setSystemTime(new Date("2026-06-13T17:00:00Z"));
			vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([]);
			vi.mocked(goalService.getActiveGoalsWithRelations).mockResolvedValue([]);
			let ran = false;
			setImmediate(() => {
				ran = true;
				vi.setSystemTime(new Date("2026-06-13T17:01:00Z"));
			});
			const series = await service.getTodayGoalCompletionSeries(7);
			expect(ran).toBe(true);
			expect(series.at(-1)!.Time).toBe("13:00");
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

	// #290: the ring, the Goals widget, the day page and the calendar count
	// the running timer, the same way the completion chart and goal/progress
	// do: as the entry it becomes if stopped now, filed under the account's
	// Entry Day Ownership.
	describe("the running timer", () => {
		// System time is 2026-06-13T17:00:00Z → 13:00 on Saturday in New York.
		const today = DateTime.fromObject({ year: 2026, month: 6, day: 13 }, { zone: ZONE });
		const dayStart = today.startOf("day").toSeconds();
		const nextDayStart = today.plus({ days: 1 }).startOf("day").toSeconds();
		const at = (hours: number) => dayStart + hours * 3600;
		const settingsFor = (entry_fill_type: Settings["entry_fill_type"]): Settings => ({
			id: 1, user_id: 7, timezone_id: 1, entry_fill_type, goal_percentage_calculation_type: "weight_per_goal",
		});
		const runningSince = (start_time: number) =>
			vi.mocked(flowRepository.getCurrentFlow).mockResolvedValue({ id: 1, user_id: 7, time_bucket_id: 3, description: null, start_time });

		beforeEach(() => {
			vi.mocked(settingsRepository.getSettingsByUserId).mockResolvedValue(settingsFor("end_time"));
		});

		describe("on a day with a stored entry and a timer", () => {
			beforeEach(() => {
				// Work (4h) is met by a stored entry; Read (30 min) by a timer
				// that has been running on its bucket since 12:30.
				vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([
					buildEntryWithBucket({ id: 1, time_bucket_id: 1, start_time: at(8), end_time: at(12) }),
				]);
				runningSince(at(12.5));
				vi.mocked(goalService.getActiveGoalsWithRelations).mockResolvedValue([
					buildFullTimeGoal({ id: 1, name: "Work", weight: "1", bucketIds: [1], ranges: [{ minimum: 4 * 3600, maximum: null, time_type: "all_days" }] }),
					buildFullTimeGoal({ id: 2, name: "Read", weight: "1", bucketIds: [3], ranges: [{ minimum: 1800, maximum: null, time_type: "all_days" }] }),
				]);
			});

			it("GOAL-1: the Goal Progress ring counts it, as the completion chart does", async () => {
				const series = await service.getTodayGoalCompletionSeries(7);
				const ring = await service.getTodayPercentage(7);

				expect(series.at(-1)!.Completion).toBe(100);
				expect(ring).toBe(100);
			});

			it("GOAL-1: the Goals widget shows its minutes on the goal", async () => {
				const read = (await service.getTodayGoalStatuses(7)).find((goal) => goal.name === "Read")!;

				expect(read.duration).toBe(1800);
				expect(read.status).toBe("complete");
			});

			it("GOAL-1: today's range — the day page and the calendar cell — counts it", async () => {
				const result = await service.calculateDayPercentageFromRange(7, today, dayStart, nextDayStart, false);

				expect(result.totalPercentage).toBe(100);
				expect(result.goalStatuses.find((goal) => goal.name === "Read")!.duration).toBe(1800);
			});

			it("reads the entries and the timer in one snapshot, so stopping it between the reads cannot drop or double it", async () => {
				let inSnapshot = false;
				const transactionManager = mockTransactionManager();
				vi.mocked(transactionManager.runReadOnlySnapshot).mockImplementation(async (work) => {
					inSnapshot = true;
					try { return await work(); } finally { inSnapshot = false; }
				});
				service = new PercentageService({ goalService, settingsRepository, entryRepository, flowRepository, goalOverrideRepository, timezoneService, transactionManager });
				const readInSnapshot: boolean[] = [];
				const entries = vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).getMockImplementation()!;
				const flow = vi.mocked(flowRepository.getCurrentFlow).getMockImplementation()!;
				vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockImplementation(async (...args) => { readInSnapshot.push(inSnapshot); return await entries(...args); });
				vi.mocked(flowRepository.getCurrentFlow).mockImplementation(async (...args) => { readInSnapshot.push(inSnapshot); return await flow(...args); });

				await service.getTodayPercentage(7);
				await service.getTodayGoalStatuses(7);

				expect(readInSnapshot).toEqual([true, true, true, true]);
			});
		});

		it("is left out of a closed day, which is the only kind the day-record cache stores", async () => {
			// Under start_time a timer started yesterday evening belongs to
			// yesterday once it is banked, but yesterday's score is cached, so
			// it must not include a number that is still growing.
			vi.mocked(settingsRepository.getSettingsByUserId).mockResolvedValue(settingsFor("start_time"));
			vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([]);
			runningSince(dayStart - 3600);
			vi.mocked(goalService.getActiveGoalsWithRelations).mockResolvedValue([
				buildFullTimeGoal({ id: 2, name: "Read", weight: "1", bucketIds: [3], ranges: [{ minimum: 1800, maximum: null, time_type: "all_days" }] }),
			]);

			const yesterday = today.minus({ days: 1 });
			const result = await service.calculateDayPercentageFromRange(7, yesterday, dayStart - 86_400, dayStart, true);

			expect(result.goalStatuses[0]!.duration).toBe(0);
			expect(flowRepository.getCurrentFlow).not.toHaveBeenCalled();
		});

		// TST-4 and COR-5: a timer started an hour before midnight counts on
		// the chart, the ring and the Goals widget exactly as its entry will
		// once it is stopped, so stopping it moves no number.
		it.each([
			// Under end_time the whole entry will belong to today, from its real start.
			["end_time", 50, 100, 14 * 3600],
			// Under start_time it will belong to yesterday.
			["start_time", 0, 0, 0],
			// Under split_time today owns the part after midnight (COR-5: nothing at 00:00).
			["split_time", 0, 100, 13 * 3600],
		] as const)("counts a timer started before midnight as its entry will count under %s", async (fillType, atMidnight, now, duration) => {
			vi.mocked(settingsRepository.getSettingsByUserId).mockResolvedValue(settingsFor(fillType));
			vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([]);
			runningSince(dayStart - 3600);
			vi.mocked(goalService.getActiveGoalsWithRelations).mockResolvedValue([
				buildFullTimeGoal({ id: 2, name: "Read", weight: "1", bucketIds: [3], ranges: [{ minimum: 7200, maximum: null, time_type: "all_days" }] }),
			]);

			const series = await service.getTodayGoalCompletionSeries(7);
			const ring = await service.getTodayPercentage(7);
			const statuses = await service.getTodayGoalStatuses(7);

			expect(series[0]!.Time).toBe("00:00");
			expect(series[0]!.Completion).toBe(atMidnight);
			expect(series.at(-1)!.Completion).toBe(now);
			expect(ring).toBe(now);
			expect(statuses[0]!.duration).toBe(duration);
		});
	});

	describe("calculateDayPercentages", () => {
		const timeline = new TimezoneTimeline([], ZONE);

		it("returns empty without querying when given no days", async () => {
			expect(await service.calculateDayPercentages(7, [])).toEqual([]);
			expect(settingsRepository.getSettingsByUserId).not.toHaveBeenCalled();
			expect(entryRepository.getEntriesWithBucketOverlappingRange).not.toHaveBeenCalled();
			expect(goalService.getGoalsWithRelationsActiveBetween).not.toHaveBeenCalled();
		});

		it("loads entries, goals and overrides once across multiple days and matches per-day scoring", async () => {
			const settings = settingsWith("weight_per_minute")!;
			const day1 = timeline.bounds("2026-06-10");
			const day2 = timeline.bounds("2026-06-11");
			const day3 = timeline.bounds("2026-06-12");

			// Goal 1 was edited at the start of 2026-06-11 (superseded by goal 2).
			const oldGoal = buildFullTimeGoal({
				id: 1,
				weight: "1",
				bucketIds: [10],
				ranges: [{ minimum: 3600, maximum: null, time_type: "all_days" }],
				periodStart: day1.dayStart - 86400,
				periodEnd: day2.dayStart,
			});
			const newGoal = buildFullTimeGoal({
				id: 2,
				weight: "2",
				bucketIds: [10],
				ranges: [{ minimum: 7200, maximum: null, time_type: "all_days" }],
				periodStart: day2.dayStart,
				periodEnd: null,
			});

			// Entry crossing midnight from 2026-06-10 23:00 to 2026-06-11 01:00 (owned by 06-11 under end_time).
			const entries = [
				buildEntryWithBucket({ id: 1, time_bucket_id: 10, start_time: day1.dayStart + 3600, end_time: day1.dayStart + 5400 }),
				buildEntryWithBucket({ id: 2, time_bucket_id: 10, start_time: day2.dayStart - 3600, end_time: day2.dayStart + 3600 }),
			];
			const override = buildGoalOverride({ id: 9, time_goal_id: 2, date: "2026-06-12", minimum: 0, maximum: 600, reason: "Rest" });

			vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue(entries);
			vi.mocked(goalService.getGoalsWithRelationsActiveBetween).mockResolvedValue([oldGoal, newGoal]);
			vi.mocked(goalOverrideRepository.getOverridesByGoalIdsAndDates).mockResolvedValue([override]);

			const results = await service.calculateDayPercentages(
				7,
				[
					{ date: DateTime.fromISO("2026-06-10", { zone: "utc" }), ...day1, markIncompleteAsFail: true },
					{ date: DateTime.fromISO("2026-06-11", { zone: "utc" }), ...day2, markIncompleteAsFail: true },
					{ date: DateTime.fromISO("2026-06-12", { zone: "utc" }), ...day3, markIncompleteAsFail: true },
				],
				{ settings },
			);

			expect(settingsRepository.getSettingsByUserId).not.toHaveBeenCalled();
			expect(entryRepository.getEntriesWithBucketOverlappingRange).toHaveBeenCalledTimes(1);
			expect(entryRepository.getEntriesWithBucketOverlappingRange).toHaveBeenCalledWith(7, day1.dayStart, day3.nextDayStart);
			expect(goalService.getGoalsWithRelationsActiveBetween).toHaveBeenCalledTimes(1);
			expect(goalOverrideRepository.getOverridesByGoalIdsAndDates).toHaveBeenCalledTimes(1);
			expect(flowRepository.getCurrentFlow).not.toHaveBeenCalled();

			// Day 1: oldGoal (min 3600), 1800s logged → 50%, fail
			expect(results[0]!.totalPercentage).toBe(50);
			expect(results[0]!.goalStatuses.map((g) => g.goalId)).toEqual([1]);
			// Day 2: newGoal (min 7200), 7200s overnight entry ends on day 2 → 100%, added/updated
			expect(results[1]!.totalPercentage).toBe(100);
			expect(results[1]!.goalStatuses[0]).toMatchObject({ goalId: 2, goalAddedUpdated: true, status: "complete" });
			// Day 3: newGoal with override [0, 600], 0s logged → 100%
			expect(results[2]!.totalPercentage).toBe(100);
			expect(results[2]!.goalStatuses[0]).toMatchObject({ goalId: 2, overrideId: 9, overrideReason: "Rest", status: "complete" });
		});

		it("reuses preloaded settings and countedEntries in calculateDayPercentageFromRange", async () => {
			const settings = settingsWith("weight_per_goal")!;
			const day = timeline.bounds("2026-06-10");
			vi.mocked(goalService.getActiveGoalsWithRelations).mockResolvedValue([
				buildFullTimeGoal({ id: 1, weight: "1", bucketIds: [10], ranges: [{ minimum: 100, maximum: null, time_type: "all_days" }] }),
			]);

			const result = await service.calculateDayPercentageFromRange(
				7,
				DateTime.fromISO("2026-06-10", { zone: "utc" }),
				day.dayStart,
				day.nextDayStart,
				true,
				{
					settings,
					countedEntries: [{ time_bucket_id: 10, start_time: day.dayStart, end_time: day.dayStart + 50 }],
				},
			);

			expect(settingsRepository.getSettingsByUserId).not.toHaveBeenCalled();
			expect(entryRepository.getEntriesWithBucketOverlappingRange).not.toHaveBeenCalled();
			expect(result.totalPercentage).toBe(50);
		});
	});
});
