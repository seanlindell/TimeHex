import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { DateTime } from "luxon";
import { DayRecordService } from "~~/app/utils/server/services/DayRecordService";
import {
	mockPercentageService,
	mockTimezoneService,
	mockSettingsRepository,
	mockDayRecordRepository,
} from "../helpers/mocks";
import type { IPercentageService, CalculatedDayPercentage } from "~~/app/utils/server/services/interfaces/IPercentageService";
import type { ITimezoneService } from "~~/app/utils/server/services/interfaces/ITimezoneService";
import type { ISettingsRepository } from "~~/app/utils/server/repositories/interfaces/ISettingsRepository";
import type { IDayRecordRepository } from "~~/app/utils/server/repositories/interfaces/IDayRecordRepository";
import type { DayRecord } from "~~/shared/types/repository/DayRecord";

const ZONE = "America/New_York";

describe("DayRecordService", () => {
	let percentageService: IPercentageService;
	let timezoneService: ITimezoneService;
	let settingsRepository: ISettingsRepository;
	let dayRecordRepository: IDayRecordRepository;
	let service: DayRecordService;

	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date("2026-06-13T17:00:00.000Z")); // Saturday; ~13:00 in NY
		percentageService = mockPercentageService();
		timezoneService = mockTimezoneService();
		settingsRepository = mockSettingsRepository();
		dayRecordRepository = mockDayRecordRepository();
		service = new DayRecordService({ percentageService, timezoneService, settingsRepository, dayRecordRepository });

		vi.mocked(settingsRepository.getUserTimezone).mockResolvedValue({ timezoneId: 1, timezoneName: ZONE });
		vi.mocked(timezoneService.getTimezonesForDay).mockResolvedValue({ StartTimeZoneName: ZONE, EndTimeZoneName: ZONE });
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	const day = (iso: string) => DateTime.fromISO(iso, { zone: ZONE });

	const dayRecord = (overrides: Partial<DayRecord> = {}): DayRecord => ({
		id: 99,
		user_id: 7,
		date: "2026-06-10",
		cached_percentage: "55.50",
		last_updated: "2026-06-10T00:00:00.000",
		...overrides,
	});

	const calcResult: CalculatedDayPercentage = {
		totalPercentage: 80,
		goalStatuses: [
			{
				goalId: 1,
				name: "Goal",
				code: "G",
				color: "#fff",
				min: 100,
				max: 200,
				duration: 120,
				weight: 1,
				status: "incomplete",
				complete: false,
				formattedDuration: "02:00",
				overrideId: null,
				overrideReason: null,
				goalAddedUpdated: false,
			},
		],
	};

	describe("future days", () => {
		it("clears any record and returns an empty result without calculating", async () => {
			vi.mocked(dayRecordRepository.getDayRecordByDate).mockResolvedValue(null);

			const result = await service.getDayRecord(7, day("2026-06-20"));

			expect(result).toEqual({ totalPercentage: null, goalStatuses: [] });
			expect(dayRecordRepository.getDayRecordByDate).toHaveBeenCalledTimes(1);
			expect(percentageService.calculateDayPercentageFromRange).not.toHaveBeenCalled();
			expect(timezoneService.getTimezonesForDay).not.toHaveBeenCalled();
		});

		it("deletes an existing record (and its goal instances) when clearing a future day", async () => {
			vi.mocked(dayRecordRepository.getDayRecordByDate).mockResolvedValue(dayRecord({ id: 42, date: "2026-06-20" }));

			await service.getDayRecord(7, day("2026-06-20"));

			expect(dayRecordRepository.deleteDayRecordGoalInstances).toHaveBeenCalledWith(42);
			expect(dayRecordRepository.deleteDayRecord).toHaveBeenCalledWith(42, 7);
		});
	});

	describe("current day", () => {
		it("clears the cached record and returns a freshly calculated result", async () => {
			vi.mocked(dayRecordRepository.getDayRecordByDate).mockResolvedValue(null);
			vi.mocked(percentageService.calculateDayPercentageFromRange).mockResolvedValue(calcResult);

			const result = await service.getDayRecord(7, day("2026-06-13"));

			expect(result).toEqual(calcResult);
			expect(percentageService.calculateDayPercentageFromRange).toHaveBeenCalledTimes(1);
			// Nothing is persisted for the current day.
			expect(dayRecordRepository.createDayRecord).not.toHaveBeenCalled();
		});
	});

	describe("past day — cached", () => {
		it("returns the cached percentage and goal statuses without recalculating", async () => {
			vi.mocked(dayRecordRepository.getDayRecordByDate).mockResolvedValue(dayRecord());
			vi.mocked(dayRecordRepository.getDayRecordGoalInstancesWithGoal).mockResolvedValue([
				{ goal_id: 1, name: "Goal", code: "G", color: "#fff", weight: "1", min: 100, max: 200, duration: 120, override_id: 9, override_reason: "Sick day", period_start: day("2026-06-09").toSeconds() },
			]);

			const result = await service.getDayRecord(7, day("2026-06-10"));

			expect(result.totalPercentage).toBe(55.5);
			expect(result.goalStatuses).toEqual([
				{ goalId: 1, name: "Goal", code: "G", color: "#fff", weight: "1", min: 100, max: 200, duration: 120, overrideId: 9, overrideReason: "Sick day", goalAddedUpdated: false },
			]);
			expect(percentageService.calculateDayPercentageFromRange).not.toHaveBeenCalled();
			expect(dayRecordRepository.createDayRecord).not.toHaveBeenCalled();
		});

		it("flags a cached goal whose active period started on the record's day", async () => {
			vi.mocked(dayRecordRepository.getDayRecordByDate).mockResolvedValue(dayRecord());
			vi.mocked(dayRecordRepository.getDayRecordGoalInstancesWithGoal).mockResolvedValue([
				{ goal_id: 1, name: "Goal", code: "G", color: "#fff", weight: "1", min: 100, max: 200, duration: 120, override_id: null, override_reason: null, period_start: day("2026-06-10").plus({ hours: 9 }).toSeconds() },
			]);

			const result = await service.getDayRecord(7, day("2026-06-10"));

			expect(result.goalStatuses[0]!.goalAddedUpdated).toBe(true);
		});
	});

	describe("past day — recompute", () => {
		it("computes and persists a new record when nothing is cached", async () => {
			vi.mocked(dayRecordRepository.getDayRecordByDate).mockResolvedValue(null);
			vi.mocked(percentageService.calculateDayPercentageFromRange).mockResolvedValue(calcResult);
			vi.mocked(dayRecordRepository.createDayRecord).mockResolvedValue(500);

			const result = await service.getDayRecord(7, day("2026-06-10"));

			expect(result).toEqual(calcResult);
			expect(dayRecordRepository.createDayRecord).toHaveBeenCalledTimes(1);
			expect(dayRecordRepository.createDayRecord).toHaveBeenCalledWith(
				expect.objectContaining({ user_id: 7, date: "2026-06-10", cached_percentage: "80.00" }),
			);
			expect(dayRecordRepository.createDayRecordGoalInstances).toHaveBeenCalledTimes(1);
			expect(dayRecordRepository.createDayRecordGoalInstances).toHaveBeenCalledWith([
				expect.objectContaining({
					day_record_id: 500,
					time_goal_id: 1,
					duration: 120,
					cached_time_minimum: 100,
					cached_time_maximum: 200,
				}),
			]);
		});

		it("deletes the stale record first when forceUpdate is set", async () => {
			vi.mocked(dayRecordRepository.getDayRecordByDate).mockResolvedValue(dayRecord({ id: 99 }));
			vi.mocked(dayRecordRepository.getDayRecordGoalInstancesWithGoal).mockResolvedValue([]);
			vi.mocked(percentageService.calculateDayPercentageFromRange).mockResolvedValue(calcResult);
			vi.mocked(dayRecordRepository.createDayRecord).mockResolvedValue(501);

			await service.getDayRecord(7, day("2026-06-10"), true);

			expect(dayRecordRepository.deleteDayRecordGoalInstances).toHaveBeenCalledWith(99);
			expect(dayRecordRepository.deleteDayRecord).toHaveBeenCalledWith(99, 7);
			expect(dayRecordRepository.createDayRecord).toHaveBeenCalledTimes(1);
		});
	});
});
