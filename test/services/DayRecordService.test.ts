import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { DateTime } from "luxon";
import { DayRecordService } from "~~/app/utils/server/services/DayRecordService";
import {
	mockPercentageService,
	mockTimezoneService,
	mockSettingsRepository,
	mockDayRecordRepository,
	mockEntryRepository,
} from "../helpers/mocks";
import type { IPercentageService, CalculatedDayPercentage } from "~~/app/utils/server/services/interfaces/IPercentageService";
import type { ITimezoneService } from "~~/app/utils/server/services/interfaces/ITimezoneService";
import type { ISettingsRepository } from "~~/app/utils/server/repositories/interfaces/ISettingsRepository";
import type { IDayRecordRepository } from "~~/app/utils/server/repositories/interfaces/IDayRecordRepository";
import type { IEntryRepository } from "~~/app/utils/server/repositories/interfaces/IEntryRepository";
import type { DayRecord } from "~~/shared/types/repository/DayRecord";

const ZONE = "America/New_York";

describe("DayRecordService", () => {
	let percentageService: IPercentageService;
	let timezoneService: ITimezoneService;
	let settingsRepository: ISettingsRepository;
	let dayRecordRepository: IDayRecordRepository;
	let entryRepository: IEntryRepository;
	let service: DayRecordService;

	const day = (iso: string) => DateTime.fromISO(iso, { zone: ZONE });

	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date("2026-06-13T17:00:00.000Z")); // Saturday; ~13:00 in NY
		percentageService = mockPercentageService();
		timezoneService = mockTimezoneService();
		settingsRepository = mockSettingsRepository();
		dayRecordRepository = mockDayRecordRepository();
		entryRepository = mockEntryRepository();
		service = new DayRecordService({ percentageService, timezoneService, settingsRepository, dayRecordRepository, entryRepository });

		vi.mocked(settingsRepository.getUserTimezone).mockResolvedValue({ timezoneId: 1, timezoneName: ZONE });
		vi.mocked(timezoneService.getTimezonesForDay).mockResolvedValue({ StartTimeZoneName: ZONE, EndTimeZoneName: ZONE });
		vi.mocked(timezoneService.getTimezoneNameAt).mockResolvedValue(ZONE);
		// Long before every day these tests ask about, so the first-entry cutoff
		// stays out of the way unless a test moves it.
		vi.mocked(entryRepository.getFirstEntryEndTime).mockResolvedValue(day("2026-01-01").toSeconds());
	});

	afterEach(() => {
		vi.useRealTimers();
	});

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

	describe("days before the first entry", () => {
		it("clears any record and returns an empty result, exactly like a future day", async () => {
			vi.mocked(entryRepository.getFirstEntryEndTime).mockResolvedValue(day("2026-06-10").plus({ hours: 9 }).toSeconds());
			vi.mocked(dayRecordRepository.getDayRecordByDate).mockResolvedValue(null);

			const result = await service.getDayRecord(7, day("2026-06-09"));

			expect(result).toEqual({ totalPercentage: null, goalStatuses: [] });
			expect(percentageService.calculateDayPercentageFromRange).not.toHaveBeenCalled();
			expect(dayRecordRepository.createDayRecord).not.toHaveBeenCalled();
		});

		it("deletes a stale cached record left over from before the cutoff moved", async () => {
			vi.mocked(entryRepository.getFirstEntryEndTime).mockResolvedValue(day("2026-06-10").plus({ hours: 9 }).toSeconds());
			vi.mocked(dayRecordRepository.getDayRecordByDate).mockResolvedValue(dayRecord({ id: 77, date: "2026-06-09" }));

			await service.getDayRecord(7, day("2026-06-09"));

			expect(dayRecordRepository.deleteDayRecordGoalInstances).toHaveBeenCalledWith(77);
			expect(dayRecordRepository.deleteDayRecord).toHaveBeenCalledWith(77, 7);
		});

		it("still reports the day the first entry landed on", async () => {
			vi.mocked(entryRepository.getFirstEntryEndTime).mockResolvedValue(day("2026-06-10").plus({ hours: 9 }).toSeconds());
			vi.mocked(dayRecordRepository.getDayRecordByDate).mockResolvedValue(null);
			vi.mocked(percentageService.calculateDayPercentageFromRange).mockResolvedValue(calcResult);
			vi.mocked(dayRecordRepository.createDayRecord).mockResolvedValue(600);

			const result = await service.getDayRecord(7, day("2026-06-10"));

			expect(result).toEqual(calcResult);
		});

		// The boundary between those two: an entry ending at exactly midnight
		// finished in the day that just closed, and the entry queries count it
		// there, so the cutoff has to name that day and not the one opening.
		it("reports the day that closed when the first entry ends exactly at midnight", async () => {
			vi.mocked(entryRepository.getFirstEntryEndTime).mockResolvedValue(day("2026-06-10").toSeconds());
			vi.mocked(dayRecordRepository.getDayRecordByDate).mockResolvedValue(null);
			vi.mocked(percentageService.calculateDayPercentageFromRange).mockResolvedValue(calcResult);
			vi.mocked(dayRecordRepository.createDayRecord).mockResolvedValue(600);

			const result = await service.getDayRecord(7, day("2026-06-09"));

			expect(result).toEqual(calcResult);
			expect(dayRecordRepository.deleteDayRecord).not.toHaveBeenCalled();
		});

		it("keeps the day an overnight entry started on blank, since it is scored against the day it ended", async () => {
			// Ends 00:30 on the 10th, so the 9th holds none of it.
			vi.mocked(entryRepository.getFirstEntryEndTime).mockResolvedValue(day("2026-06-10").plus({ minutes: 30 }).toSeconds());
			vi.mocked(dayRecordRepository.getDayRecordByDate).mockResolvedValue(null);

			const result = await service.getDayRecord(7, day("2026-06-09"));

			expect(result).toEqual({ totalPercentage: null, goalStatuses: [] });
			expect(percentageService.calculateDayPercentageFromRange).not.toHaveBeenCalled();
		});

		it("places the cutoff with the zone in effect when the first entry ended, not today's", async () => {
			// 01:00 UTC on the 10th: still the 9th in Los Angeles, where the entry
			// was logged, but already the 10th in Tokyo, where the account is now.
			// The day it actually landed on must survive.
			vi.mocked(settingsRepository.getUserTimezone).mockResolvedValue({ timezoneId: 2, timezoneName: "Asia/Tokyo" });
			vi.mocked(timezoneService.getTimezoneNameAt).mockResolvedValue("America/Los_Angeles");
			vi.mocked(entryRepository.getFirstEntryEndTime).mockResolvedValue(
				DateTime.fromISO("2026-06-10T01:00:00.000Z", { zone: "utc" }).toSeconds(),
			);
			vi.mocked(dayRecordRepository.getDayRecordByDate).mockResolvedValue(null);
			vi.mocked(percentageService.calculateDayPercentageFromRange).mockResolvedValue(calcResult);
			vi.mocked(dayRecordRepository.createDayRecord).mockResolvedValue(700);

			const result = await service.getDayRecord(7, DateTime.fromISO("2026-06-09", { zone: "Asia/Tokyo" }));

			expect(result).toEqual(calcResult);
			expect(dayRecordRepository.deleteDayRecord).not.toHaveBeenCalled();
		});

		it("blanks the whole past for an account with no entries at all", async () => {
			vi.mocked(entryRepository.getFirstEntryEndTime).mockResolvedValue(null);
			vi.mocked(dayRecordRepository.getDayRecordByDate).mockResolvedValue(null);

			const result = await service.getDayRecord(7, day("2026-06-10"));

			expect(result).toEqual({ totalPercentage: null, goalStatuses: [] });
			expect(percentageService.calculateDayPercentageFromRange).not.toHaveBeenCalled();
		});

		it("leaves today alone for an account with no entries yet, so its first day still ticks along", async () => {
			vi.mocked(entryRepository.getFirstEntryEndTime).mockResolvedValue(null);
			vi.mocked(dayRecordRepository.getDayRecordByDate).mockResolvedValue(null);
			vi.mocked(percentageService.calculateDayPercentageFromRange).mockResolvedValue(calcResult);

			const result = await service.getDayRecord(7, day("2026-06-13"));

			expect(result).toEqual(calcResult);
		});
	});

	describe("getDayRecordsForRange", () => {
		it("returns one record per day, inclusive of both ends", async () => {
			vi.mocked(dayRecordRepository.getDayRecordByDate).mockResolvedValue(dayRecord());
			vi.mocked(dayRecordRepository.getDayRecordGoalInstancesWithGoal).mockResolvedValue([]);

			const results = await service.getDayRecordsForRange(7, "2026-06-08", "2026-06-12");

			expect(results).toHaveLength(5);
		});

		it("blanks the days before the first entry and reports the rest", async () => {
			vi.mocked(entryRepository.getFirstEntryEndTime).mockResolvedValue(day("2026-06-10").plus({ hours: 9 }).toSeconds());
			vi.mocked(dayRecordRepository.getDayRecordByDate).mockResolvedValue(dayRecord());
			vi.mocked(dayRecordRepository.getDayRecordGoalInstancesWithGoal).mockResolvedValue([]);

			const results = await service.getDayRecordsForRange(7, "2026-06-08", "2026-06-12");

			expect(results.map((record) => record.totalPercentage)).toEqual([null, null, 55.5, 55.5, 55.5]);
		});

		it("looks the cutoff up once for the whole range rather than once per day", async () => {
			vi.mocked(dayRecordRepository.getDayRecordByDate).mockResolvedValue(dayRecord());
			vi.mocked(dayRecordRepository.getDayRecordGoalInstancesWithGoal).mockResolvedValue([]);

			await service.getDayRecordsForRange(7, "2026-06-08", "2026-06-12");

			expect(entryRepository.getFirstEntryEndTime).toHaveBeenCalledTimes(1);
			expect(settingsRepository.getUserTimezone).toHaveBeenCalledTimes(1);
		});
	});
});
