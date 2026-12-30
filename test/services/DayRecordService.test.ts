import { mockDayCacheService } from "~~/test/helpers/dayCache";
import { TimezoneTimeline } from "~~/app/utils/server/services/timezoneTimeline";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { DateTime } from "luxon";
import { DayRecordService, MAX_RECORD_RANGE_DAYS } from "~~/app/utils/server/services/DayRecordService";
import {
	mockSettingsRepository, mockPercentageService,
	mockTimezoneService,
	mockDayRecordRepository,
	mockEntryRepository,
} from "../helpers/mocks";
import type { IPercentageService, CalculatedDayPercentage } from "~~/app/utils/server/services/interfaces/IPercentageService";
import type { ITimezoneService } from "~~/app/utils/server/services/interfaces/ITimezoneService";
import type { IDayRecordRepository } from "~~/app/utils/server/repositories/interfaces/IDayRecordRepository";
import type { IEntryRepository } from "~~/app/utils/server/repositories/interfaces/IEntryRepository";
import type { ISettingsRepository } from "~~/app/utils/server/repositories/interfaces/ISettingsRepository";
import type { DayRecord } from "~~/shared/types/repository/DayRecord";

const ZONE = "America/New_York";

/** The account's first entry times, for an entry ending at `end` (or none at all). */
const firstEnding = (end: number | null) => (end == null ? null : { start: end - 60, end });

describe("DayRecordService", () => {
	let percentageService: IPercentageService;
	let timezoneService: ITimezoneService;
	let dayRecordRepository: IDayRecordRepository;
	let entryRepository: IEntryRepository;
	let settingsRepository: ISettingsRepository;
	let service: DayRecordService;

	const day = (iso: string) => DateTime.fromISO(iso, { zone: ZONE });

	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date("2026-06-13T17:00:00.000Z")); // Saturday; ~13:00 in NY
		percentageService = mockPercentageService();
		timezoneService = mockTimezoneService();
		dayRecordRepository = mockDayRecordRepository();
		entryRepository = mockEntryRepository();
		settingsRepository = mockSettingsRepository();
		service = new DayRecordService({ dayCacheService: mockDayCacheService(), settingsRepository, percentageService, timezoneService, dayRecordRepository, entryRepository });

		vi.mocked(timezoneService.getTimeline).mockResolvedValue(new TimezoneTimeline([], ZONE));
		// Long before every day these tests ask about, so the first-entry cutoff
		// stays out of the way unless a test moves it.
		vi.mocked(entryRepository.getFirstEntryTimes).mockResolvedValue(firstEnding(day("2026-01-01").toSeconds()));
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

	// What DayRecordService exposes: the documented dayRecordType shape without
	// PercentageService's internal `status`, `complete`, and `formattedDuration` fields (API-15).
	const expectedDayRecord = {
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
			expect(timezoneService.getTimeline).toHaveBeenCalledTimes(1);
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

			expect(result).toEqual(expectedDayRecord);
			expect(Object.keys(result.goalStatuses[0]!).sort()).toEqual([
				"code",
				"color",
				"duration",
				"goalAddedUpdated",
				"goalId",
				"max",
				"min",
				"name",
				"overrideId",
				"overrideReason",
				"weight",
			]);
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

			expect(result).toEqual(expectedDayRecord);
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
			vi.mocked(entryRepository.getFirstEntryTimes).mockResolvedValue(firstEnding(day("2026-06-10").plus({ hours: 9 }).toSeconds()));
			vi.mocked(dayRecordRepository.getDayRecordByDate).mockResolvedValue(null);

			const result = await service.getDayRecord(7, day("2026-06-09"));

			expect(result).toEqual({ totalPercentage: null, goalStatuses: [] });
			expect(percentageService.calculateDayPercentageFromRange).not.toHaveBeenCalled();
			expect(dayRecordRepository.createDayRecord).not.toHaveBeenCalled();
		});

		it("deletes a stale cached record left over from before the cutoff moved", async () => {
			vi.mocked(entryRepository.getFirstEntryTimes).mockResolvedValue(firstEnding(day("2026-06-10").plus({ hours: 9 }).toSeconds()));
			vi.mocked(dayRecordRepository.getDayRecordByDate).mockResolvedValue(dayRecord({ id: 77, date: "2026-06-09" }));

			await service.getDayRecord(7, day("2026-06-09"));

			expect(dayRecordRepository.deleteDayRecordGoalInstances).toHaveBeenCalledWith(77);
			expect(dayRecordRepository.deleteDayRecord).toHaveBeenCalledWith(77, 7);
		});

		it("still reports the day the first entry landed on", async () => {
			vi.mocked(entryRepository.getFirstEntryTimes).mockResolvedValue(firstEnding(day("2026-06-10").plus({ hours: 9 }).toSeconds()));
			vi.mocked(dayRecordRepository.getDayRecordByDate).mockResolvedValue(null);
			vi.mocked(percentageService.calculateDayPercentageFromRange).mockResolvedValue(calcResult);
			vi.mocked(dayRecordRepository.createDayRecord).mockResolvedValue(600);

			const result = await service.getDayRecord(7, day("2026-06-10"));

			expect(result).toEqual(expectedDayRecord);
		});

		// The boundary between those two: an entry ending at exactly midnight
		// finished in the day that just closed, and the entry queries count it
		// there, so the cutoff has to name that day and not the one opening.
		it("reports the day that closed when the first entry ends exactly at midnight", async () => {
			vi.mocked(entryRepository.getFirstEntryTimes).mockResolvedValue(firstEnding(day("2026-06-10").toSeconds()));
			vi.mocked(dayRecordRepository.getDayRecordByDate).mockResolvedValue(null);
			vi.mocked(percentageService.calculateDayPercentageFromRange).mockResolvedValue(calcResult);
			vi.mocked(dayRecordRepository.createDayRecord).mockResolvedValue(600);

			const result = await service.getDayRecord(7, day("2026-06-09"));

			expect(result).toEqual(expectedDayRecord);
			expect(dayRecordRepository.deleteDayRecord).not.toHaveBeenCalled();
		});

		it("keeps the day an overnight entry started on blank, since it is scored against the day it ended", async () => {
			// Ends 00:30 on the 10th, so the 9th holds none of it.
			vi.mocked(entryRepository.getFirstEntryTimes).mockResolvedValue(firstEnding(day("2026-06-10").plus({ minutes: 30 }).toSeconds()));
			vi.mocked(dayRecordRepository.getDayRecordByDate).mockResolvedValue(null);

			const result = await service.getDayRecord(7, day("2026-06-09"));

			expect(result).toEqual({ totalPercentage: null, goalStatuses: [] });
			expect(percentageService.calculateDayPercentageFromRange).not.toHaveBeenCalled();
		});

		// Under the other Entry Day Ownership settings the day the entry
		// started owns all of it (start_time) or its first part (split_time).
		it.each(["start_time", "split_time"] as const)("reports the day an overnight first entry started on under %s", async (entry_fill_type) => {
			vi.mocked(settingsRepository.getSettingsByUserIdForUpdate).mockResolvedValue({ id: 1, user_id: 7, timezone_id: 1, entry_fill_type, goal_percentage_calculation_type: "weight_per_goal" });
			// 23:00 on the 9th to 00:30 on the 10th.
			vi.mocked(entryRepository.getFirstEntryTimes).mockResolvedValue({
				start: day("2026-06-09").plus({ hours: 23 }).toSeconds(),
				end: day("2026-06-10").plus({ minutes: 30 }).toSeconds(),
			});
			vi.mocked(dayRecordRepository.getDayRecordByDate).mockResolvedValue(null);
			vi.mocked(percentageService.calculateDayPercentageFromRange).mockResolvedValue(calcResult);
			vi.mocked(dayRecordRepository.createDayRecord).mockResolvedValue(600);

			expect(await service.getDayRecord(7, day("2026-06-09"))).toEqual(expectedDayRecord);
			expect((await service.getDayRecord(7, day("2026-06-08"))).totalPercentage).toBeNull();
		});

		it("places the cutoff with the zone in effect when the first entry ended, not today's", async () => {
			// 01:00 UTC on the 10th: still the 9th in Los Angeles, where the entry
			// was logged, but already the 10th in Tokyo, where the account is now.
			// The day it actually landed on must survive.
			vi.mocked(timezoneService.getTimeline).mockResolvedValue(new TimezoneTimeline([
                { ChangedAt: 0, Zone: "America/Los_Angeles" },
                { ChangedAt: day("2026-06-12").toSeconds(), Zone: "Asia/Tokyo" },
            ], "Asia/Tokyo"));
			vi.mocked(entryRepository.getFirstEntryTimes).mockResolvedValue(firstEnding(DateTime.fromISO("2026-06-10T01:00:00.000Z", { zone: "utc" }).toSeconds()));
			vi.mocked(dayRecordRepository.getDayRecordByDate).mockResolvedValue(null);
			vi.mocked(percentageService.calculateDayPercentageFromRange).mockResolvedValue(calcResult);
			vi.mocked(dayRecordRepository.createDayRecord).mockResolvedValue(700);

			const result = await service.getDayRecord(7, DateTime.fromISO("2026-06-09", { zone: "Asia/Tokyo" }));

			expect(result).toEqual(expectedDayRecord);
			expect(dayRecordRepository.deleteDayRecord).not.toHaveBeenCalled();
		});

		it("blanks the whole past for an account with no entries at all", async () => {
			vi.mocked(entryRepository.getFirstEntryTimes).mockResolvedValue(firstEnding(null));
			vi.mocked(dayRecordRepository.getDayRecordByDate).mockResolvedValue(null);

			const result = await service.getDayRecord(7, day("2026-06-10"));

			expect(result).toEqual({ totalPercentage: null, goalStatuses: [] });
			expect(percentageService.calculateDayPercentageFromRange).not.toHaveBeenCalled();
		});

		it("leaves today alone for an account with no entries yet, so its first day still ticks along", async () => {
			vi.mocked(entryRepository.getFirstEntryTimes).mockResolvedValue(firstEnding(null));
			vi.mocked(dayRecordRepository.getDayRecordByDate).mockResolvedValue(null);
			vi.mocked(percentageService.calculateDayPercentageFromRange).mockResolvedValue(calcResult);

			const result = await service.getDayRecord(7, day("2026-06-13"));

			expect(result).toEqual(expectedDayRecord);
		});
	});

	describe("getDayRecordsForRange", () => {
		function mockCachedDates() {
			vi.mocked(dayRecordRepository.getDayRecordsByDates).mockImplementation(async (_, dates) =>
				dates.map((date, id) => dayRecord({ date, id })));
		}

		it("returns one record per day, inclusive of both ends", async () => {
			mockCachedDates();

			const results = await service.getDayRecordsForRange(7, "2026-06-08", "2026-06-12");

			expect(results).toHaveLength(5);
		});

		it("blanks the days before the first entry and reports the rest", async () => {
			vi.mocked(entryRepository.getFirstEntryTimes).mockResolvedValue(firstEnding(day("2026-06-10").plus({ hours: 9 }).toSeconds()));
			mockCachedDates();

			const results = await service.getDayRecordsForRange(7, "2026-06-08", "2026-06-12");

			expect(results.map((record) => record.totalPercentage)).toEqual([null, null, 55.5, 55.5, 55.5]);
		});

		// Hackathon security review S4: one GET over 1900–2099 was 73,049
		// reads, and 0001–9999 would have been 3.65 million.
		it("answers no records, and reads nothing, for a range longer than the cap or backwards", async () => {
			expect(await service.getDayRecordsForRange(7, "1900-01-01", "2099-12-31")).toEqual([]);
			expect(await service.getDayRecordsForRange(7, "2026-01-01", "2026-03-04")).toEqual([]); // 63 days
			expect(await service.getDayRecordsForRange(7, "2026-06-12", "2026-06-08")).toEqual([]);

			expect(dayRecordRepository.getDayRecordsByDates).not.toHaveBeenCalled();
			expect(timezoneService.getTimeline).not.toHaveBeenCalled();
		});

		it("answers a range exactly as long as the cap", async () => {
			mockCachedDates();

			expect(await service.getDayRecordsForRange(7, "2026-01-01", "2026-03-03")).toHaveLength(MAX_RECORD_RANGE_DAYS);
		});

		it("looks the cutoff up once for the whole range rather than once per day", async () => {
			mockCachedDates();

			await service.getDayRecordsForRange(7, "2026-06-08", "2026-06-12");

			expect(entryRepository.getFirstEntryTimes).toHaveBeenCalledTimes(1);
			expect(timezoneService.getTimeline).toHaveBeenCalledTimes(1);
		});

		describe("one record per calendar date (#250)", () => {
			beforeEach(() => {
				mockCachedDates();
				vi.mocked(percentageService.calculateDayPercentages).mockImplementation(async (_userId, targets) =>
					targets.map(() => calcResult));
				vi.mocked(dayRecordRepository.createDayRecords).mockImplementation(async (rows) =>
					rows.map((row, idx) => ({ id: 800 + idx, date: row.date })));
			});

            function zoneHistory(before: string, after: string, switchDate: string) {
                vi.mocked(timezoneService.getTimeline).mockResolvedValue(new TimezoneTimeline([
                    { ChangedAt: 0, Zone: before },
                    { ChangedAt: DateTime.fromISO(switchDate, { zone: before }).plus({ hours: 12 }).toSeconds(), Zone: after },
                ], after));
            }

			/** Every calendar date from `start` through `end`, inclusive. */
			function datesBetween(start: string, end: string): string[] {
				const dates: string[] = [];
				for (let date = DateTime.fromISO(start, { zone: "utc" }); date.toISODate()! <= end; date = date.plus({ days: 1 })) {
					dates.push(date.toISODate()!);
				}
				return dates;
			}

			/** The dates the service read, in calendar order. */
			const datesRead = () => vi.mocked(dayRecordRepository.getDayRecordsByDates).mock.calls.flatMap(([, dates]) => dates);

			it("returns 26 records for 2026-10-21 through 2026-11-15 after a move east", async () => {
				// The reported query, run the morning after. The range opens in
				// Chicago and closes in New York, an hour further east, so the
				// last local midnight fell after the end boundary and was dropped.
				vi.setSystemTime(new Date("2026-11-16T09:45:00.000Z"));
				zoneHistory("America/Chicago", "America/New_York", "2026-11-01");

				const results = await service.getDayRecordsForRange(7, "2026-10-21", "2026-11-15");

				expect(results).toHaveLength(26);
				expect(datesRead()).toEqual(datesBetween("2026-10-21", "2026-11-15"));
			});

			it("does not add a day after a move a whole day west", async () => {
				// Kiritimati (UTC+14) to Pago Pago (UTC-11): the old walk's end
				// boundary sat more than a day past the last local midnight.
				vi.setSystemTime(new Date("2026-11-16T09:45:00.000Z"));
				zoneHistory("Pacific/Kiritimati", "Pacific/Pago_Pago", "2026-11-01");

				const results = await service.getDayRecordsForRange(7, "2026-10-21", "2026-11-15");

				expect(results).toHaveLength(26);
				expect(datesRead()).toEqual(datesBetween("2026-10-21", "2026-11-15"));
			});

			it.each([
				["the autumn DST change", "2026-10-21", "2026-11-15"],
				["the spring DST change", "2026-02-20", "2026-03-20"],
				["a year end", "2027-12-20", "2028-01-10"],
				["a leap day", "2028-02-20", "2028-03-05"],
			])("returns one record per date across %s in a single zone", async (_label, start, end) => {
				vi.setSystemTime(new Date("2028-06-01T12:00:00.000Z"));

				const results = await service.getDayRecordsForRange(7, start, end);

				expect(results).toHaveLength(datesBetween(start, end).length);
				expect(datesRead()).toEqual(datesBetween(start, end));
			});

			it("returns one record across a DST change whose clocks skip midnight", async () => {
				// Santiago springs forward at midnight, so 2026-09-06 has no 00:00.
				vi.setSystemTime(new Date("2026-11-16T12:00:00.000Z"));
				zoneHistory("America/Santiago", "America/Santiago", "2026-01-01");

				const results = await service.getDayRecordsForRange(7, "2026-09-01", "2026-09-10");

				expect(results).toHaveLength(10);
				expect(datesRead()).toEqual(datesBetween("2026-09-01", "2026-09-10"));
			});

			it("returns one record for a single-day range, even on the day of a move", async () => {
				vi.setSystemTime(new Date("2026-11-16T09:45:00.000Z"));
				zoneHistory("America/Chicago", "America/New_York", "2026-11-15");

				const results = await service.getDayRecordsForRange(7, "2026-11-15", "2026-11-15");

				expect(results).toHaveLength(1);
				expect(datesRead()).toEqual(["2026-11-15"]);
			});

			it("returns nothing when the range ends before it starts", async () => {
				const results = await service.getDayRecordsForRange(7, "2026-06-12", "2026-06-08");

				expect(results).toEqual([]);
			});
		});

		describe("batch calculation and caching", () => {
			it("loads missing days and today in a single calculateDayPercentages call and bulk-persists only past days", async () => {
				const settings = { id: 1, user_id: 7, timezone_id: 1, entry_fill_type: "end_time" as const, goal_percentage_calculation_type: "weight_per_goal" as const };
				vi.mocked(settingsRepository.getSettingsByUserIdForUpdate).mockResolvedValue(settings);
				// 06-10 is cached as 0.00 (a valid hit, must not recompute); 06-11 and 06-12 are missing; 06-13 is today.
				vi.mocked(dayRecordRepository.getDayRecordsByDates).mockResolvedValue([
					dayRecord({ id: 10, date: "2026-06-10", cached_percentage: "0.00" }),
				]);
				vi.mocked(percentageService.calculateDayPercentages).mockResolvedValue([
					{ ...calcResult, totalPercentage: 40 },
					{ ...calcResult, totalPercentage: 60 },
					{ ...calcResult, totalPercentage: 80 },
				]);
				vi.mocked(dayRecordRepository.createDayRecords).mockResolvedValue([
					{ id: 101, date: "2026-06-11" },
					{ id: 102, date: "2026-06-12" },
				]);

				const results = await service.getDayRecordsForRange(7, "2026-06-10", "2026-06-13");

				expect(results.map((r) => r.totalPercentage)).toEqual([0, 40, 60, 80]);
				expect(percentageService.calculateDayPercentages).toHaveBeenCalledTimes(1);
				const [, targets, opts] = vi.mocked(percentageService.calculateDayPercentages).mock.calls[0]!;
				expect(targets.map((t) => [t.date.toISODate(), t.markIncompleteAsFail])).toEqual([
					["2026-06-11", true],
					["2026-06-12", true],
					["2026-06-13", false],
				]);
				expect(opts?.settings).toBe(settings);
				expect(dayRecordRepository.createDayRecords).toHaveBeenCalledTimes(1);
				expect(vi.mocked(dayRecordRepository.createDayRecords).mock.calls[0]![0].map((r) => [r.date, r.cached_percentage])).toEqual([
					["2026-06-11", "40.00"],
					["2026-06-12", "60.00"],
				]);
				expect(dayRecordRepository.createDayRecordGoalInstances).toHaveBeenCalledTimes(1);
				expect(vi.mocked(dayRecordRepository.createDayRecordGoalInstances).mock.calls[0]![0]).toHaveLength(2);
			});

			it("skips calculateDayPercentages entirely when every past day is cached", async () => {
				mockCachedDates();

				await service.getDayRecordsForRange(7, "2026-06-08", "2026-06-12");

				expect(percentageService.calculateDayPercentages).not.toHaveBeenCalled();
				expect(dayRecordRepository.createDayRecords).not.toHaveBeenCalled();
			});
		});
	});

	describe("getRecentDayPercentages", () => {
		const settings = { id: 1, user_id: 7, timezone_id: 1, entry_fill_type: "end_time" as const, goal_percentage_calculation_type: "weight_per_goal" as const };

		beforeEach(() => {
			vi.mocked(settingsRepository.getSettingsByUserIdForUpdate).mockResolvedValue(settings);
			vi.mocked(dayRecordRepository.createDayRecords).mockImplementation(async (rows) =>
				rows.map((row, idx) => ({ id: 900 + idx, date: row.date })));
		});

		it("returns seven formatted day percentages ending with today using one timeline read and caches the six past days", async () => {
			vi.mocked(percentageService.calculateDayPercentages).mockImplementation(async (_userId, targets) =>
				targets.map(() => ({ ...calcResult, totalPercentage: 42.7 })));

			const result = await service.getRecentDayPercentages(7);

			expect(result).toHaveLength(7);
			expect(timezoneService.getTimeline).toHaveBeenCalledTimes(1);
			expect(percentageService.calculateDayPercentages).toHaveBeenCalledTimes(1);
			expect(vi.mocked(percentageService.calculateDayPercentages).mock.calls[0]![1]).toHaveLength(7);
			expect(dayRecordRepository.createDayRecords).toHaveBeenCalledTimes(1);
			expect(vi.mocked(dayRecordRepository.createDayRecords).mock.calls[0]![0]).toHaveLength(6);
			expect(dayRecordRepository.createDayRecordGoalInstances).toHaveBeenCalledTimes(1);
			expect(result.every((d) => d.percentage === "43%")).toBe(true);
			expect(result[6]).toMatchObject({ date: "06/13", day: "Sat" });
			expect(result[0]).toMatchObject({ date: "06/07" });
		});

		it("bounds each of the seven days in the timezone active on that day", async () => {
			const changeAt = DateTime.fromISO("2026-06-11T12:00:00Z").toSeconds();
			const timeline = new TimezoneTimeline([
				{ ChangedAt: 0, Zone: "Asia/Tokyo" },
				{ ChangedAt: changeAt, Zone: ZONE },
			], ZONE);
			vi.mocked(timezoneService.getTimeline).mockResolvedValue(timeline);
			vi.mocked(percentageService.calculateDayPercentages).mockImplementation(async (_userId, targets) =>
				targets.map(() => ({ totalPercentage: 100, goalStatuses: [] })));

			await service.getRecentDayPercentages(7);

			expect(timezoneService.getTimeline).toHaveBeenCalledTimes(1);
			const targets = vi.mocked(percentageService.calculateDayPercentages).mock.calls[0]![1];
			const firstBounds = timeline.bounds("2026-06-07");
			const lastBounds = timeline.bounds("2026-06-13");
			expect(targets[0]).toMatchObject({ dayStart: firstBounds.dayStart, nextDayStart: firstBounds.nextDayStart, markIncompleteAsFail: true });
			expect(targets[6]).toMatchObject({ dayStart: lastBounds.dayStart, nextDayStart: lastBounds.nextDayStart, markIncompleteAsFail: false });
		});

		it("reads cached past days from instances without double-rounding (49.49625% stays 49%) and calculates only today", async () => {
			// 39597 / 80000 = 49.49625% → cached_percentage stores "49.50", which
			// would double-round to "50%", whereas recomputing from instances keeps "49%".
			const pastDates = ["2026-06-07", "2026-06-08", "2026-06-09", "2026-06-10", "2026-06-11", "2026-06-12"];
			vi.mocked(dayRecordRepository.getDayRecordsByDates).mockResolvedValue(
				pastDates.map((d, idx) => dayRecord({ id: 50 + idx, date: d, cached_percentage: "49.50" })),
			);
			vi.mocked(dayRecordRepository.getGoalInstancesForRecords).mockResolvedValue(
				pastDates.map((_, idx) => ({
					day_record_id: 50 + idx,
					goal_id: 1,
					name: "G",
					code: "G",
					color: "#fff",
					weight: "1",
					min: 80000,
					max: null,
					duration: 39597,
					override_id: null,
					override_reason: null,
					period_start: 0,
				})),
			);
			vi.mocked(percentageService.calculateDayPercentages).mockResolvedValue([
				{ totalPercentage: 75, goalStatuses: [] },
			]);

			const result = await service.getRecentDayPercentages(7);

			expect(percentageService.calculateDayPercentages).toHaveBeenCalledTimes(1);
			const targets = vi.mocked(percentageService.calculateDayPercentages).mock.calls[0]![1];
			expect(targets).toHaveLength(1);
			expect(targets[0]!.date.toISODate()).toBe("2026-06-13");
			expect(dayRecordRepository.createDayRecords).not.toHaveBeenCalled();
			expect(result.slice(0, 6).every((d) => d.percentage === "49%")).toBe(true);
			expect(result[6]!.percentage).toBe("75%");
		});

		it("scores days before the first entry in memory without caching them", async () => {
			vi.mocked(entryRepository.getFirstEntryTimes).mockResolvedValue(null);
			vi.mocked(percentageService.calculateDayPercentages).mockImplementation(async (_userId, targets) =>
				targets.map(() => ({ totalPercentage: 100, goalStatuses: [] })));

			const result = await service.getRecentDayPercentages(7);

			expect(result.every((d) => d.percentage === "100%")).toBe(true);
			expect(dayRecordRepository.createDayRecords).not.toHaveBeenCalled();
		});
	});
});

describe("DayRecordService historical range decisions", () => {
    afterEach(() => vi.useRealTimers());

    it("uses each day's actual closing boundary for today/future/failure/cache flags", async () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date("2026-11-10T06:00Z"));
        const timezoneService = mockTimezoneService();
        const entryRepository = mockEntryRepository();
        const dayRecordRepository = mockDayRecordRepository();
        const percentageService = mockPercentageService();
        vi.mocked(timezoneService.getTimeline).mockResolvedValue(new TimezoneTimeline([
            { ChangedAt: 0, Zone: "America/New_York" },
            { ChangedAt: Date.parse("2026-11-10T02:00Z") / 1000, Zone: "America/Los_Angeles" },
        ], "America/Los_Angeles"));
        vi.mocked(entryRepository.getFirstEntryTimes).mockResolvedValue(firstEnding(Date.parse("2026-11-08T12:00Z") / 1000));
        vi.mocked(dayRecordRepository.getDayRecordsByDates).mockResolvedValue([]);
        vi.mocked(dayRecordRepository.createDayRecords).mockResolvedValue([{ id: 50, date: "2026-11-08" }]);
        vi.mocked(percentageService.calculateDayPercentages).mockResolvedValue([
            { totalPercentage: 50, goalStatuses: [] },
            { totalPercentage: 50, goalStatuses: [] },
        ]);
        const service = new DayRecordService({ dayCacheService: mockDayCacheService(), settingsRepository: mockSettingsRepository(), timezoneService, entryRepository, dayRecordRepository, percentageService });
        const records = await service.getDayRecordsForRange(7, "2026-11-08", "2026-11-10");
        expect(records.map((r) => r.totalPercentage)).toEqual([50, 50, null]);
        const targets = vi.mocked(percentageService.calculateDayPercentages).mock.calls[0]![1];
        expect(targets[0]).toMatchObject({ markIncompleteAsFail: true });
        expect(targets[1]).toMatchObject({ dayStart: Date.parse("2026-11-09T05:00Z") / 1000, nextDayStart: Date.parse("2026-11-10T08:00Z") / 1000, markIncompleteAsFail: false });
        expect(dayRecordRepository.createDayRecords).toHaveBeenCalledTimes(1);
        expect(vi.mocked(dayRecordRepository.createDayRecords).mock.calls[0]![0]).toHaveLength(1);

        // Once closed and cached, a goal added after NY midnight is still a Nov 9 update.
        vi.setSystemTime(new Date("2026-11-11T12:00Z"));
        vi.mocked(dayRecordRepository.getDayRecordsByDates).mockResolvedValue([{ id: 99, user_id: 7, date: "2026-11-09", cached_percentage: "50", last_updated: "2026-11-11" }]);
        vi.mocked(dayRecordRepository.getGoalInstancesForRecords).mockResolvedValue([{ day_record_id: 99,
            goal_id: 1, name: "G", code: "G", color: "#ffffff", weight: "1", min: 0, max: null, duration: 0,
            override_id: null, override_reason: null, period_start: Date.parse("2026-11-10T06:00Z") / 1000,
        }]);
        const cached = await service.getDayRecordsForRange(7, "2026-11-09", "2026-11-09");
        expect(cached[0]!.goalStatuses[0]!.goalAddedUpdated).toBe(true);
    });
});
