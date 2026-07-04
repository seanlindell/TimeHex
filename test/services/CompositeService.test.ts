import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { CompositeService } from "~~/app/utils/server/services/CompositeService";
import { mockPercentageService, mockSettingsRepository, mockEntryRepository } from "../helpers/mocks";
import { buildEntryWithBucket } from "../helpers/fixtures";
import type { IPercentageService, CalculatedDayPercentage } from "~~/app/utils/server/services/interfaces/IPercentageService";
import type { ISettingsRepository } from "~~/app/utils/server/repositories/interfaces/ISettingsRepository";
import type { IEntryRepository } from "~~/app/utils/server/repositories/interfaces/IEntryRepository";

const ZONE = "America/New_York";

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
		service = new CompositeService({ percentageService, settingsRepository, entryRepository });

		vi.mocked(settingsRepository.getUserTimezone).mockResolvedValue({ timezoneId: 1, timezoneName: ZONE });
		vi.mocked(percentageService.calculateDayPercentageFromRange).mockResolvedValue(calcResult);
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it("maps entries, forwards the goal breakdown (including overrides), and returns the day percentage", async () => {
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
		expect(entryRepository.getEntriesWithBucketByEndTimeRange).toHaveBeenCalledTimes(1);
		expect(percentageService.calculateDayPercentageFromRange).toHaveBeenCalledTimes(1);
	});

	it("marks incomplete goals as failed for a day in the past", async () => {
		vi.mocked(entryRepository.getEntriesWithBucketByEndTimeRange).mockResolvedValue([]);

		await service.getDayComposite(7, "2026-06-10"); // before "today" (06-13)

		expect(vi.mocked(percentageService.calculateDayPercentageFromRange).mock.calls[0]![4]).toBe(true);
	});

	it("does not mark incomplete goals as failed for the current day", async () => {
		vi.mocked(entryRepository.getEntriesWithBucketByEndTimeRange).mockResolvedValue([]);

		await service.getDayComposite(7, "2026-06-13"); // today

		expect(vi.mocked(percentageService.calculateDayPercentageFromRange).mock.calls[0]![4]).toBe(false);
	});

	it("falls back to America/New_York and still computes when the user has no timezone", async () => {
		vi.mocked(settingsRepository.getUserTimezone).mockResolvedValue(null);
		vi.mocked(entryRepository.getEntriesWithBucketByEndTimeRange).mockResolvedValue([]);
		vi.mocked(percentageService.calculateDayPercentageFromRange).mockResolvedValue({ totalPercentage: 77, goalStatuses: [] });

		const result = await service.getDayComposite(7, "2026-06-13");

		expect(result).toEqual({ entries: [], goalStatuses: [], dayPercentage: 77 });
	});
});
