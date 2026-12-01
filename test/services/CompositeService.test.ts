import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { DateTime } from "luxon";
import { CompositeService } from "~~/app/utils/server/services/CompositeService";
import { mockPercentageService, mockSettingsRepository, mockEntryRepository, mockTransactionManager } from "../helpers/mocks";
import { buildEntryWithBucket } from "../helpers/fixtures";
import type { IPercentageService, CalculatedDayPercentage } from "~~/app/utils/server/services/interfaces/IPercentageService";
import type { ISettingsRepository } from "~~/app/utils/server/repositories/interfaces/ISettingsRepository";
import type { IEntryRepository } from "~~/app/utils/server/repositories/interfaces/IEntryRepository";

const ZONE = "America/New_York";
/** 09:00 on Saturday 2026-06-13 in New York, the day the tests' clock is on. */
const NINE = DateTime.fromISO("2026-06-13T09:00:00", { zone: ZONE }).toSeconds();
const at = (iso: string) => DateTime.fromISO(iso, { zone: ZONE }).toSeconds();

describe("CompositeService", () => {
	let percentageService: IPercentageService;
	let settingsRepository: ISettingsRepository;
	let entryRepository: IEntryRepository;
	let service: CompositeService;

	const calcResult: CalculatedDayPercentage = {
		totalPercentage: 77,
		goalStatuses: [
			{
				goalId: 1,
				name: "Goal",
				code: "G",
				color: "#fff",
				min: 100,
				max: 200,
				duration: 150,
				weight: 1,
				status: "complete",
				complete: true,
				formattedDuration: "02:30",
				overrideId: 9,
				overrideReason: "Sick day",
				goalAddedUpdated: false,
			},
		],
	};

	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date("2026-06-13T17:00:00.000Z")); // Saturday
		percentageService = mockPercentageService();
		settingsRepository = mockSettingsRepository();
		entryRepository = mockEntryRepository();
		service = new CompositeService({ percentageService, settingsRepository, entryRepository, transactionManager: mockTransactionManager() });

		vi.mocked(settingsRepository.getUserTimezone).mockResolvedValue({ timezoneId: 1, timezoneName: ZONE });
		vi.mocked(percentageService.calculateDayPercentageFromRange).mockResolvedValue(calcResult);
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it("maps entries, forwards the goal breakdown (including overrides), and returns the day percentage", async () => {
		vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([
			buildEntryWithBucket({
				id: 1,
				time_bucket_id: 10,
				start_time: NINE,
				end_time: NINE + 150,
				description: "deep work",
				time_bucket_name: "Work",
				time_bucket_code: "W",
				time_bucket_color: "#f00",
			}),
		]);

		const result = await service.getDayComposite(7, "2026-06-13");

		expect(result.entries).toEqual([
			{
				id: 1,
				start_time: NINE,
				end_time: NINE + 150,
				owned_start_time: NINE,
				owned_end_time: NINE + 150,
				description: "deep work",
				time_bucket_id: 10,
				time_bucket_name: "Work",
				time_bucket_code: "W",
				time_bucket_color: "#f00",
				formatted_duration: null,
			},
		]);
		expect(result.goalStatuses).toEqual([
			{
				goalId: 1,
				name: "Goal",
				code: "G",
				color: "#fff",
				min: 100,
				max: 200,
				status: "complete",
				complete: true,
				duration: 150,
				formattedDuration: "02:30",
				overrideId: 9,
				overrideReason: "Sick day",
				goalAddedUpdated: false,
			},
		]);
		expect(result.dayPercentage).toBe(77);

		expect(settingsRepository.getUserTimezone).toHaveBeenCalledTimes(1);
		expect(entryRepository.getEntriesWithBucketOverlappingRange).toHaveBeenCalledTimes(1);
		expect(percentageService.calculateDayPercentageFromRange).toHaveBeenCalledTimes(1);
	});

	it("marks incomplete goals as failed for a day in the past", async () => {
		vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([]);

		await service.getDayComposite(7, "2026-06-10"); // before "today" (06-13)

		expect(vi.mocked(percentageService.calculateDayPercentageFromRange).mock.calls[0]![4]).toBe(true);
	});

	it("does not mark incomplete goals as failed for the current day", async () => {
		vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([]);

		await service.getDayComposite(7, "2026-06-13"); // today

		expect(vi.mocked(percentageService.calculateDayPercentageFromRange).mock.calls[0]![4]).toBe(false);
	});

	it("falls back to America/New_York and still computes when the user has no timezone", async () => {
		vi.mocked(settingsRepository.getUserTimezone).mockResolvedValue(null);
		vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([]);
		vi.mocked(percentageService.calculateDayPercentageFromRange).mockResolvedValue({ totalPercentage: 77, goalStatuses: [] });

		const result = await service.getDayComposite(7, "2026-06-13");

		expect(result).toEqual({ entries: [], goalStatuses: [], dayPercentage: 77 });
	});

	describe("Entry Day Ownership", () => {
		// 23:00 on the 12th to 01:00 on the 13th: two hours across midnight.
		const overnight = () => buildEntryWithBucket({ id: 3, time_bucket_id: 10, start_time: at("2026-06-12T23:00"), end_time: at("2026-06-13T01:00") });
		const withFillType = (entry_fill_type: "end_time" | "start_time" | "split_time") =>
			vi.mocked(settingsRepository.getSettingsByUserId).mockResolvedValue({ id: 1, user_id: 7, timezone_id: 1, entry_fill_type, goal_percentage_calculation_type: "weight_per_goal" });

		it.each([
			["end_time", [0, 7200]],
			["start_time", [7200, 0]],
			["split_time", [3600, 3600]],
		] as const)("files an overnight entry under %s", async (fillType, [onTwelfth, onThirteenth]) => {
			withFillType(fillType);
			vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([overnight()]);

			const seconds = async (date: string) => (await service.getDayComposite(7, date)).entries
				.reduce((sum, entry) => sum + entry.owned_end_time - entry.owned_start_time, 0);

			expect(await seconds("2026-06-12")).toBe(onTwelfth);
			expect(await seconds("2026-06-13")).toBe(onThirteenth);
		});

		it("keeps the stored times and reports the day's part under split_time", async () => {
			withFillType("split_time");
			vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([overnight()]);

			const [entry] = (await service.getDayComposite(7, "2026-06-13")).entries;

			expect(entry).toMatchObject({
				id: 3,
				start_time: at("2026-06-12T23:00"),
				end_time: at("2026-06-13T01:00"),
				owned_start_time: at("2026-06-13T00:00"),
				owned_end_time: at("2026-06-13T01:00"),
			});
		});
	});
});
