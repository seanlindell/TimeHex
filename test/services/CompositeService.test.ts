import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { DateTime } from "luxon";
import { CompositeService } from "~~/app/utils/server/services/CompositeService";
import { TimezoneTimeline } from "~~/app/utils/server/services/timezoneTimeline";
import { mockPercentageService, mockSettingsRepository, mockEntryRepository, mockTagRepository, mockTimezoneService, mockTransactionManager } from "../helpers/mocks";
import { buildEntryWithBucket } from "../helpers/fixtures";
import type { IPercentageService, CalculatedDayPercentage } from "~~/app/utils/server/services/interfaces/IPercentageService";
import type { ISettingsRepository } from "~~/app/utils/server/repositories/interfaces/ISettingsRepository";
import type { IEntryRepository } from "~~/app/utils/server/repositories/interfaces/IEntryRepository";
import type { ITagRepository } from "~~/app/utils/server/repositories/interfaces/ITagRepository";
import type { ITimezoneService } from "~~/app/utils/server/services/interfaces/ITimezoneService";

const ZONE = "America/New_York";
/** 09:00 on Saturday 2026-06-13 in New York, the day the tests' clock is on. */
const NINE = DateTime.fromISO("2026-06-13T09:00:00", { zone: ZONE }).toSeconds();
const at = (iso: string) => DateTime.fromISO(iso, { zone: ZONE }).toSeconds();

describe("CompositeService", () => {
	let percentageService: IPercentageService;
	let settingsRepository: ISettingsRepository;
	let entryRepository: IEntryRepository;
	let tagRepository: ITagRepository;
	let timezoneService: ITimezoneService;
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
		tagRepository = mockTagRepository();
		timezoneService = mockTimezoneService();
		service = new CompositeService({ percentageService, settingsRepository, entryRepository, tagRepository, timezoneService, transactionManager: mockTransactionManager() });

		vi.mocked(timezoneService.getTimeline).mockResolvedValue(new TimezoneTimeline([], ZONE));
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

		vi.mocked(tagRepository.getTagDetailsForEntryIds).mockResolvedValue([
			{ entry_id: 1, tag_id: 42, name: "Focus", code: "FOC", color: "#0f0" },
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
				tag_ids: [42],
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

		expect(timezoneService.getTimeline).toHaveBeenCalledTimes(1);
		expect(entryRepository.getEntriesWithBucketOverlappingRange).toHaveBeenCalledTimes(1);
		expect(settingsRepository.getSettingsByUserId).toHaveBeenCalledTimes(1);
		expect(tagRepository.getTagDetailsForEntryIds).toHaveBeenCalledWith([1]);
		expect(percentageService.calculateDayPercentageFromRange).toHaveBeenCalledTimes(1);
		expect(vi.mocked(percentageService.calculateDayPercentageFromRange).mock.calls[0]![5]).toEqual(
			expect.objectContaining({
				countedEntries: [expect.objectContaining({ id: 1, start_time: NINE, end_time: NINE + 150 })],
			}),
		);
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

	it("uses the historical timezone from the account timeline rather than the current zone", async () => {
		const changeAt = DateTime.fromISO("2026-06-01T00:00:00Z").toSeconds();
		const timeline = new TimezoneTimeline([
			{ ChangedAt: 0, Zone: "Asia/Tokyo" },
			{ ChangedAt: changeAt, Zone: ZONE },
		], ZONE);
		vi.mocked(timezoneService.getTimeline).mockResolvedValue(timeline);
		vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([]);

		await service.getDayComposite(7, "2026-03-10");

		const { dayStart, nextDayStart } = timeline.bounds("2026-03-10");
		expect(entryRepository.getEntriesWithBucketOverlappingRange).toHaveBeenCalledWith(7, dayStart, nextDayStart);
		expect(percentageService.calculateDayPercentageFromRange).toHaveBeenCalledWith(
			7,
			DateTime.fromISO("2026-03-10", { zone: "utc" }),
			dayStart,
			nextDayStart,
			true,
			expect.objectContaining({ countedEntries: [] }),
		);
	});

	it("returns an empty day without querying entries or goals for a skipped date", async () => {
		const changeAt = DateTime.fromISO("2026-11-10T10:30:00Z").toSeconds();
		vi.mocked(timezoneService.getTimeline).mockResolvedValue(new TimezoneTimeline([
			{ ChangedAt: 0, Zone: "Pacific/Pago_Pago" },
			{ ChangedAt: changeAt, Zone: "Pacific/Kiritimati" },
		], "Pacific/Kiritimati"));

		const result = await service.getDayComposite(7, "2026-11-10");

		expect(result).toEqual({ entries: [], goalStatuses: [], dayPercentage: 0 });
		expect(entryRepository.getEntriesWithBucketOverlappingRange).not.toHaveBeenCalled();
		expect(percentageService.calculateDayPercentageFromRange).not.toHaveBeenCalled();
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
