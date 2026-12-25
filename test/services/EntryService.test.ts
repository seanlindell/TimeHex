import { TimezoneTimeline } from "~~/app/utils/server/services/timezoneTimeline";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { DateTime } from "luxon";
import { EntryService } from "~~/app/utils/server/services/EntryService";
import {
	mockEntryRepository,
	mockTagRepository,
	mockBucketRepository,
	mockSettingsRepository,
	mockDayRecordRepository,
	mockTimezoneService,
	mockTransactionManager,
} from "../helpers/mocks";
import { DayCacheService } from "~~/app/utils/server/services/DayCacheService";
import type { IDayRecordRepository } from "~~/app/utils/server/repositories/interfaces/IDayRecordRepository";
import { buildEntryWithBucket } from "../helpers/fixtures";
import type { IEntryRepository } from "~~/app/utils/server/repositories/interfaces/IEntryRepository";
import type { ITagRepository } from "~~/app/utils/server/repositories/interfaces/ITagRepository";
import type { IBucketRepository } from "~~/app/utils/server/repositories/interfaces/IBucketRepository";
import type { ISettingsRepository } from "~~/app/utils/server/repositories/interfaces/ISettingsRepository";
import type { ITimezoneService } from "~~/app/utils/server/services/interfaces/ITimezoneService";
import type { ITransactionManager } from "~~/app/utils/server/interfaces/ITransactionManager";
import type { Entry as RepositoryEntry } from "~~/shared/types/repository/Entry";
import type { Settings } from "~~/shared/types/repository/Settings";
import {
	EARLIEST_ENTRY_TIME,
	MAX_ENTRY_DURATION_SECONDS,
	MAX_ENTRY_END_AHEAD_SECONDS,
} from "~~/shared/utils/entryBounds";

const ZONE = "America/New_York";

describe("EntryService", () => {
	let entryRepository: IEntryRepository;
	let tagRepository: ITagRepository;
	let bucketRepository: IBucketRepository;
	let settingsRepository: ISettingsRepository;
	let transactionManager: ITransactionManager;
	let dayRecordRepository: IDayRecordRepository;
	let timezoneService: ITimezoneService;
	let service: EntryService;

	const NOW_MS = Date.parse("2026-06-13T17:00:00.000Z");
	/** An entry time a few hours before now, inside the entry bounds. */
	const T0 = Math.floor(NOW_MS / 1000) - 4 * 3600;

	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date(NOW_MS));
		entryRepository = mockEntryRepository();
		tagRepository = mockTagRepository();
		bucketRepository = mockBucketRepository();
		settingsRepository = mockSettingsRepository();
		transactionManager = mockTransactionManager();
		dayRecordRepository = mockDayRecordRepository();
		timezoneService = mockTimezoneService();
		vi.mocked(timezoneService.getTimeline).mockResolvedValue(new TimezoneTimeline([], "UTC"));
		const dayCacheService = new DayCacheService({ transactionManager: mockTransactionManager(), dayRecordRepository, timezoneService });
		service = new EntryService({ dayCacheService, entryRepository, tagRepository, bucketRepository, settingsRepository, timezoneService, transactionManager });
	});

	afterEach(() => {
		vi.useRealTimers();
	});

    it("yields during a long heatmap entry without losing any hours", async () => {
        vi.useRealTimers();
        const from = Date.parse("2026-01-01T00:00Z") / 1000;
        const to = from + 30 * 86400;
        vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([
            buildEntryWithBucket({ time_bucket_id: 5, start_time: from, end_time: to }),
        ]);
        let ran = false;
        setImmediate(() => { ran = true; });
        const result = await service.getHourlyBucketHeatmap(7, from, to, new TimezoneTimeline([], "UTC"));
        expect(ran).toBe(true);
        expect(result.Weekly.flat()).toEqual(Array(168).fill(5));
    });

    it("splits heatmap hours at a mid-hour timezone change and traverses repeated DST hours", async () => {
        const from = Date.parse("2026-11-01T05:00Z") / 1000;
        const to = Date.parse("2026-11-01T08:00Z") / 1000;
        vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([
            buildEntryWithBucket({ time_bucket_id: 5, start_time: from, end_time: to }),
        ]);
        const clock = new TimezoneTimeline([
            { ChangedAt: 0, Zone: "America/New_York" },
            { ChangedAt: Date.parse("2026-11-01T07:30Z") / 1000, Zone: "Asia/Tokyo" },
        ], "Asia/Tokyo");
        const result = await service.getHourlyBucketHeatmap(7, from, to, clock);
        expect(result.Weekly[0]![1]).toBe(5); // both fall-back 01:00 hours
        expect(result.Weekly[0]![2]).toBe(5); // 02:00-02:30 in NY
        expect(result.Weekly[0]![16]).toBe(5); // 16:30-17:00 in Tokyo
        expect(result.Combined[3]).toBeNull();
    });

    // Lord Howe falls back 30 minutes, 02:00 +11:00 to 01:30 +10:30, so its
    // 01:30-02:00 happens twice. Each hour step has to advance (it once
    // landed where it began there, and the request never returned).
    it("walks a 30-minute DST rollback without stalling", async () => {
        const from = Date.parse("2026-04-04T13:30Z") / 1000; // 00:30 +11:00
        const to = Date.parse("2026-04-04T16:00Z") / 1000; // 02:30 +10:30
        vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([
            buildEntryWithBucket({ time_bucket_id: 5, start_time: from, end_time: to }),
        ]);
        const clock = new TimezoneTimeline([
            { ChangedAt: 0, Zone: "America/New_York" },
            { ChangedAt: Date.parse("2026-04-01T00:00Z") / 1000, Zone: "Australia/Lord_Howe" },
        ], "Australia/Lord_Howe");
        const result = await service.getHourlyBucketHeatmap(7, from, to, clock);
        expect(result.Weekly[0]!.slice(0, 4)).toEqual([5, 5, 5, null]); // Sunday 00:00-02:59
        expect(result.Combined[1]).toBe(5);
    });

    it("leaves a bucket out of the legend when its entry has no time in the range", async () => {
        const instant = Date.parse("2026-11-01T05:00Z") / 1000;
        vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([
            buildEntryWithBucket({ time_bucket_id: 5, start_time: instant - 600, end_time: instant + 600 }),
        ]);
        const clock = new TimezoneTimeline([], "America/New_York");
        const result = await service.getHourlyBucketHeatmap(7, instant, instant, clock);
        expect(result.Buckets).toEqual([]);
        expect(result.Combined.every((cell) => cell === null)).toBe(true);
    });

	const repoEntry = (overrides: Partial<RepositoryEntry> = {}): RepositoryEntry => ({
		id: 1,
		time_bucket_id: 5,
		user_id: 7,
		start_time: 0,
		end_time: 100,
		description: "old",
		...overrides,
	});

	const settings = (fill: Settings["entry_fill_type"]): Settings => ({
		id: 1,
		user_id: 7,
		timezone_id: 1,
		entry_fill_type: fill,
		goal_percentage_calculation_type: "weight_per_goal",
	});

	describe("getEntryById", () => {
		it("returns null when the entry is missing", async () => {
			vi.mocked(entryRepository.getEntryById).mockResolvedValue(null);
			expect(await service.getEntryById(1, 7)).toBeNull();
		});

		it("maps the repository row to a service model", async () => {
			vi.mocked(entryRepository.getEntryById).mockResolvedValue(repoEntry());
			expect(await service.getEntryById(1, 7)).toEqual({
				Id: 1,
				TimeBucketId: 5,
				UserId: 7,
				StartTime: 0,
				EndTime: 100,
				Description: "old",
			});
		});
	});

	describe("getEntryViewModelById", () => {
		it("returns null when the entry is missing", async () => {
			vi.mocked(entryRepository.getEntryById).mockResolvedValue(null);
			expect(await service.getEntryViewModelById(1, 7)).toBeNull();
			expect(tagRepository.getEntryTagsByEntryId).not.toHaveBeenCalled();
		});

		it("returns the edit view with its tag ids", async () => {
			vi.mocked(entryRepository.getEntryById).mockResolvedValue(repoEntry());
			vi.mocked(tagRepository.getEntryTagsByEntryId).mockResolvedValue([
				{ id: 1, entry_id: 1, tag_id: 3 },
				{ id: 2, entry_id: 1, tag_id: 4 },
			]);

			expect(await service.getEntryViewModelById(1, 7)).toEqual({
				Id: 1,
				StartTime: 0,
				EndTime: 100,
				Description: "old",
				TimeBucketId: 5,
				TagIds: [3, 4],
			});
		});

		it("preserves null Description in JSON output instead of omitting it (API-18)", async () => {
			vi.mocked(entryRepository.getEntryById).mockResolvedValue(repoEntry({ description: null }));
			vi.mocked(tagRepository.getEntryTagsByEntryId).mockResolvedValue([]);

			const view = await service.getEntryViewModelById(1, 7);
			const serialized = JSON.parse(JSON.stringify(view)) as Record<string, unknown>;

			expect("Description" in serialized).toBe(true);
			expect(serialized.Description).toBeNull();
		});
	});

	describe("getTodayEntries", () => {
		const dayStart = Math.floor(DateTime.fromMillis(NOW_MS).setZone(ZONE).startOf("day").toSeconds());
		// Exclusive: the first instant of tomorrow, so an entry ending at 23:59:59 is still today's.
		const nextDayStart = Math.floor(DateTime.fromMillis(NOW_MS).setZone(ZONE).startOf("day").plus({ days: 1 }).toSeconds());

		beforeEach(() => {
			vi.mocked(timezoneService.getTimeline).mockResolvedValue(new TimezoneTimeline([], ZONE));
		});

		it("shows the same historical clock on the dashboard and day page after a move", async () => {
			const move = Date.parse("2026-06-13T14:00:00Z") / 1000;
			vi.mocked(timezoneService.getTimeline).mockResolvedValue(new TimezoneTimeline([
				{ ChangedAt: 0, Zone: "America/New_York" },
				{ ChangedAt: move, Zone: "Europe/London" },
			], "Europe/London"));
			vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([
				buildEntryWithBucket({ start_time: move - 3600, end_time: move }),
			]);

			const today = await service.getTodayEntries(7);
			expect(today[0]).toMatchObject({ OwnedStartZone: "America/New_York", OwnedEndZone: "America/New_York" });
			expect(today).toEqual(await service.getSummaryEntries(7, { date: "2026-06-13" }));
		});

		// The bug: these queries were bounded below only, so "today" meant
		// everything from this morning onwards and a future-dated entry stayed
		// in the list permanently.
		it.each(["end_time", "start_time", "split_time"] as const)(
			"asks for what overlaps today, bounded at both ends of the day, under %s",
			async (fillType) => {
				vi.mocked(settingsRepository.getSettingsByUserId).mockResolvedValue(settings(fillType));
				vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([]);

				await service.getTodayEntries(7);

				expect(entryRepository.getEntriesWithBucketOverlappingRange).toHaveBeenCalledWith(7, dayStart, nextDayStart);
			},
		);

		// The Entry Day Ownership setting, through the rule every report shares.
		it.each([
			["end_time", [1, 2]],
			["start_time", [2, 3]],
			["split_time", [1, 2, 3]],
		] as const)("keeps the entries today owns under %s", async (fillType, expected) => {
			vi.mocked(settingsRepository.getSettingsByUserId).mockResolvedValue(settings(fillType));
			vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([
				buildEntryWithBucket({ id: 1, start_time: dayStart - 100, end_time: dayStart + 100, time_bucket_id: 5 }),
				buildEntryWithBucket({ id: 2, start_time: dayStart + 200, end_time: dayStart + 300, time_bucket_id: 5 }),
				buildEntryWithBucket({ id: 3, start_time: nextDayStart - 100, end_time: nextDayStart + 100, time_bucket_id: 5 }),
			]);

			const result = await service.getTodayEntries(7);

			expect(result.map((entry) => entry.Id)).toEqual(expected);
		});

		it("keeps the stored start and reports today's part from the day start when the fill type is split_time", async () => {
			vi.mocked(settingsRepository.getSettingsByUserId).mockResolvedValue(settings("split_time"));
			vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([
				buildEntryWithBucket({ id: 1, start_time: 0, end_time: dayStart + 500, time_bucket_id: 5 }),
			]);

			const result = await service.getTodayEntries(7);

			// The stored start stays, for an edit to send back; the owned part is today's.
			expect(result[0]!.StartTime).toBe(0);
			expect(result[0]!.OwnedStartTime).toBe(dayStart);
		});

		it("keeps the stored end and reports today's part up to the day end when the fill type is split_time", async () => {
			vi.mocked(settingsRepository.getSettingsByUserId).mockResolvedValue(settings("split_time"));
			vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([
				buildEntryWithBucket({ id: 1, start_time: nextDayStart - 500, end_time: nextDayStart + 5000, time_bucket_id: 5 }),
			]);

			const result = await service.getTodayEntries(7);

			// Previously only the leading edge was clamped, so tonight's entry
			// was reported with tomorrow's end time.
			expect(result[0]!.OwnedEndTime).toBe(nextDayStart);
			expect(result[0]!.EndTime).toBe(nextDayStart + 5000);
			expect(result[0]!.OwnedStartTime).toBe(nextDayStart - 500);
		});
	});

	describe("getSummaryEntries", () => {
		beforeEach(() => {
			vi.mocked(timezoneService.getTimeline).mockResolvedValue(new TimezoneTimeline([], ZONE));
		});

		it("returns mapped entries with an explicit range and no running flow without reading timezone history", async () => {
			vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([
				buildEntryWithBucket({ id: 1, start_time: 10, end_time: 70, time_bucket_id: 5 }),
			]);

			const result = await service.getSummaryEntries(7, {
				startTime: 0,
				endTime: 1000,
				minimumDuration: 30,
				date: "2026-06-10",
			});

			expect(result.map((entry) => entry.Id)).toEqual([1]);
			// The "longer than" rule runs in SQL, on the whole entry.
			expect(entryRepository.getEntriesWithBucketOverlappingRange).toHaveBeenCalledWith(7, 0, 1000, 30);
			expect(timezoneService.getTimeline).not.toHaveBeenCalled();
		});

		it("bounds a requested historical date by the account's timezone history", async () => {
			const timeline = new TimezoneTimeline([
				{ ChangedAt: 0, Zone: "Asia/Tokyo" },
				{ ChangedAt: DateTime.fromISO("2026-06-01T00:00:00Z").toSeconds(), Zone: ZONE },
			], ZONE);
			vi.mocked(timezoneService.getTimeline).mockResolvedValue(timeline);
			const { dayStart, nextDayStart } = timeline.bounds("2026-03-10");
			vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([
				buildEntryWithBucket({ start_time: dayStart + 60, end_time: dayStart + 600 }),
			]);

			const entries = await service.getSummaryEntries(7, { date: "2026-03-10" });
			expect(entries[0]).toMatchObject({ OwnedStartZone: "Asia/Tokyo", OwnedEndZone: "Asia/Tokyo" });
			expect(entryRepository.getEntriesWithBucketOverlappingRange).toHaveBeenCalledWith(7, dayStart, nextDayStart, 0);
		});

		it("returns empty without querying entries for a skipped date", async () => {
			const timeline = new TimezoneTimeline([
				{ ChangedAt: 0, Zone: "Pacific/Pago_Pago" },
				{ ChangedAt: DateTime.fromISO("2026-11-10T10:30:00Z").toSeconds(), Zone: "Pacific/Kiritimati" },
			], "Pacific/Kiritimati");
			vi.mocked(timezoneService.getTimeline).mockResolvedValue(timeline);

			expect(await service.getSummaryEntries(7, { date: "2026-11-10" })).toEqual([]);
			expect(entryRepository.getEntriesWithBucketOverlappingRange).not.toHaveBeenCalled();
		});

		// Without `overlapping`, the range lists what it owns under the
		// account's Entry Day Ownership setting, as the day views do.
		it.each([
			["end_time", [[1, 10, 70]]],
			["start_time", [[1, 10, 70], [3, 900, 1500]]],
			["split_time", [[1, 10, 70], [3, 900, 1000]]],
		] as const)("lists the entries the range owns under %s", async (fillType, expected) => {
			vi.mocked(settingsRepository.getSettingsByUserId).mockResolvedValue(settings(fillType));
			vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([
				buildEntryWithBucket({ id: 1, start_time: 10, end_time: 70, time_bucket_id: 5 }),
				buildEntryWithBucket({ id: 3, start_time: 900, end_time: 1500, time_bucket_id: 5 }),
			]);

			const result = await service.getSummaryEntries(7, { startTime: 0, endTime: 1000, minimumDuration: 0, date: undefined as never });

			expect(result.map((entry) => [entry.Id, entry.OwnedStartTime, entry.OwnedEndTime])).toEqual(expected);
			// The stored times are always kept.
			expect(result.every((entry) => entry.Id !== 3 || (entry.StartTime === 900 && entry.EndTime === 1500))).toBe(true);
		});

		it("reads every entry overlapping the range when asked to, with the same minimum duration", async () => {
			vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([
				buildEntryWithBucket({ id: 1, start_time: 10, end_time: 70, time_bucket_id: 5 }),
				buildEntryWithBucket({ id: 3, start_time: 900, end_time: 1500, time_bucket_id: 5 }),
			]);

			const result = await service.getSummaryEntries(7, {
				startTime: 0,
				endTime: 1000,
				minimumDuration: 30,
				date: undefined as never,
				overlapping: true,
			});

			// One running on past the range is kept, unclipped.
			expect(result.map((entry) => entry.Id)).toEqual([1, 3]);
			expect(result[1]!.OwnedEndTime).toBe(1500);
			expect(entryRepository.getEntriesWithBucketOverlappingRange).toHaveBeenCalledWith(7, 0, 1000, 30);
		});

		it("finds no overlap in an empty or reversed range, as the query string gives it", async () => {
			for (const [startTime, endTime] of [["500", "500"], ["1000", "999"]]) {
				const result = await service.getSummaryEntries(7, {
					startTime: startTime as never,
					endTime: endTime as never,
					minimumDuration: 0,
					date: undefined as never,
					overlapping: true,
				});
				expect(result).toEqual([]);
			}
			expect(entryRepository.getEntriesWithBucketOverlappingRange).not.toHaveBeenCalled();

			// "999" < "1000" is false as text: the bounds are compared as numbers.
			vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([]);
			await service.getSummaryEntries(7, { startTime: "999" as never, endTime: "1000" as never, minimumDuration: 0, date: undefined as never, overlapping: true });
			expect(entryRepository.getEntriesWithBucketOverlappingRange).toHaveBeenCalledWith(7, 999, 1000, 0);
		});

		it("returns an empty list for today when no entries have been logged", async () => {
			const today = DateTime.fromMillis(NOW_MS).setZone(ZONE).toFormat("yyyy-MM-dd");
			vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([]);

			const result = await service.getSummaryEntries(7, { date: today } as never);

			expect(result).toEqual([]);
		});

		// Regression: the method used to append a synthetic entry for the running flow when the
		// requested day was today. Its Id was a *flow* id in a list of EntryViews, so clients that
		// passed it to entry/edit, entry/delete, or entry/split silently addressed an unrelated
		// real entry. The service no longer reads flow data at all — clients use flow/current.
		it("returns only real entries for today, never the running flow", async () => {
			const today = DateTime.fromMillis(NOW_MS).setZone(ZONE).toFormat("yyyy-MM-dd");
			const nowS = Math.floor(NOW_MS / 1000);
			vi.mocked(entryRepository.getEntriesWithBucketOverlappingRange).mockResolvedValue([
				buildEntryWithBucket({ id: 1, start_time: nowS - 70, end_time: nowS - 10, time_bucket_id: 5 }),
			]);

			const result = await service.getSummaryEntries(7, { date: today } as never);

			expect(result.map((entry) => entry.Id)).toEqual([1]);
			// Every id maps to a row the entry repository returned, so it is safe to send to entry/*.
			expect(result.every((entry) => entry.Id === 1)).toBe(true);
			// Timestamps stay whole-second entry columns, never a fractional Luxon toSeconds() value.
			expect(result.every((entry) => Number.isInteger(entry.EndTime))).toBe(true);
			expect(tagRepository.getFlowTagsByFlowId).not.toHaveBeenCalled();
		});
	});

	describe("searchEntries", () => {
		it("aggregates total duration, count, and formatted duration", async () => {
			vi.mocked(entryRepository.searchEntriesWithBucket).mockResolvedValue([
				buildEntryWithBucket({ id: 1, start_time: 0, end_time: 100 }),
				buildEntryWithBucket({ id: 2, start_time: 0, end_time: 50 }),
			]);

			const result = await service.searchEntries(7, {
				startTime: 0,
				endTime: 0,
				minDuration: 0,
				maxDuration: 0,
				bucketIds: [],
				description: null,
				tagIds: [],
				matchRule: "bucket_or_all_tags",
			});

			expect(result.EntryCount).toBe(2);
			expect(result.TotalDuration).toBe(150);
			expect(result.FormattedDuration).toBe("02:30");
			expect(result.Query).toHaveLength(2);
		});

		it("passes the filters through to the repository unchanged", async () => {
			vi.mocked(entryRepository.searchEntriesWithBucket).mockResolvedValue([]);

			const filters = {
				startTime: 100,
				endTime: 200,
				minDuration: 5,
				maxDuration: 500,
				bucketIds: [1, 2],
				description: "focus",
				tagIds: [3, 4],
				matchRule: "bucket_and_all_tags" as const,
			};

			await service.searchEntries(7, filters);

			expect(entryRepository.searchEntriesWithBucket).toHaveBeenCalledWith(7, filters);
		});
	});

	describe("createEntry", () => {
		const baseInput = { timeBucketId: 5, startTime: T0, endTime: T0 + 100, description: "manual", newTags: [9] };
		const bucket = { id: 5, name: "Work", code: "WRK", color: "#00FF00", user_id: 7, deleted: false };

		beforeEach(() => {
			vi.mocked(bucketRepository.getBucketById).mockResolvedValue(bucket);
			vi.mocked(tagRepository.getTagsByIds).mockResolvedValue([{ id: 9, name: "t", code: "T", color: "#000", user_id: 7 }]);
			vi.mocked(entryRepository.createEntry).mockResolvedValue(42);
		});

		it("returns null when the start time is not before the end time", async () => {
			expect(await service.createEntry(7, { ...baseInput, startTime: T0 + 100, endTime: T0 + 100 })).toBeNull();
			expect(entryRepository.createEntry).not.toHaveBeenCalled();
		});

		// Hackathon security review S4: an entry from 1970 to 2100 forced about
		// 47,000 day-record recomputes inside one request, and an end near
		// Luxon's maximum first built an array of ~10^8 dates.
		it("refuses an entry outside the time bounds before any work", async () => {
			const now = Math.floor(NOW_MS / 1000);
			const endOf2100 = Date.parse("2100-12-31T00:00:00Z") / 1000;

			expect(await service.createEntry(7, { ...baseInput, startTime: 0, endTime: endOf2100 })).toBeNull();
			expect(await service.createEntry(7, { ...baseInput, startTime: EARLIEST_ENTRY_TIME - 100, endTime: EARLIEST_ENTRY_TIME + 100 })).toBeNull();
			expect(await service.createEntry(7, { ...baseInput, startTime: now, endTime: now + MAX_ENTRY_END_AHEAD_SECONDS + 1 })).toBeNull();
			expect(await service.createEntry(7, { ...baseInput, startTime: T0 - MAX_ENTRY_DURATION_SECONDS - 1, endTime: T0 })).toBeNull();
			expect(await service.createEntry(7, { ...baseInput, startTime: Number.NaN, endTime: T0 })).toBeNull();

			expect(bucketRepository.getBucketById).not.toHaveBeenCalled();
			expect(entryRepository.createEntry).not.toHaveBeenCalled();
			// A refused create names no days to clear.
			for (const [, dates] of vi.mocked(dayRecordRepository.invalidateCache).mock.calls) expect(dates).toEqual([]);
			expect(dayRecordRepository.deleteDayRecordsBetween).not.toHaveBeenCalled();
		});

		it("accepts an entry exactly as long as the bound allows", async () => {
			expect(await service.createEntry(7, { ...baseInput, startTime: T0 - MAX_ENTRY_DURATION_SECONDS, endTime: T0 })).toBe(42);
			// Listed day by day, at most the 32 dates 31 days can touch.
			const [, dates] = vi.mocked(dayRecordRepository.invalidateCache).mock.calls[0]!;
			expect(dates!.length).toBeGreaterThan(0);
			expect(dates!.length).toBeLessThanOrEqual(32);
			expect(dayRecordRepository.deleteDayRecordsBetween).not.toHaveBeenCalled();
		});

		it("returns null when the bucket does not belong to the user", async () => {
			vi.mocked(bucketRepository.getBucketById).mockResolvedValue(null);

			expect(await service.createEntry(7, baseInput)).toBeNull();
			expect(bucketRepository.getBucketById).toHaveBeenCalledWith(5, 7);
			expect(entryRepository.createEntry).not.toHaveBeenCalled();
		});

		it("returns null when some requested tags do not belong to the user", async () => {
			vi.mocked(tagRepository.getTagsByIds).mockResolvedValue([]); // requested [9] but none resolved

			expect(await service.createEntry(7, baseInput)).toBeNull();
			expect(entryRepository.createEntry).not.toHaveBeenCalled();
		});

		it("creates the entry with its tags without eagerly calculating day records", async () => {
			const result = await service.createEntry(7, baseInput);

			expect(result).toBe(42);
			expect(entryRepository.createEntry).toHaveBeenCalledWith({
				user_id: 7,
				time_bucket_id: 5,
				description: "manual",
				start_time: T0,
				end_time: T0 + 100,
			});
			expect(tagRepository.createEntryTags).toHaveBeenCalledWith(42, [9]);
			expect(transactionManager.run).toHaveBeenCalledTimes(1);
			// The entry's days are cleared, to be rebuilt when next read.
			expect(dayRecordRepository.invalidateCache).toHaveBeenCalledWith(7, expect.arrayContaining([DateTime.fromSeconds(T0, { zone: "utc" }).toISODate()]));
		});

		it("skips tag creation when newTags is empty", async () => {
			vi.mocked(tagRepository.getTagsByIds).mockResolvedValue([]);

			const result = await service.createEntry(7, { ...baseInput, description: undefined, newTags: [] });

			expect(result).toBe(42);
			expect(entryRepository.createEntry).toHaveBeenCalledWith({
				user_id: 7,
				time_bucket_id: 5,
				description: null,
				start_time: T0,
				end_time: T0 + 100,
			});
			expect(tagRepository.createEntryTags).not.toHaveBeenCalled();
		});

		it("rejects fractional timestamps, malformed newTags, and >255/NUL/non-string descriptions (#282)", async () => {
			expect(await service.createEntry(7, { ...baseInput, startTime: T0 + 0.5, newTags: [] })).toBeNull();
			expect(await service.createEntry(7, { ...baseInput, newTags: "abc" as unknown as number[] })).toBeNull();
			expect(await service.createEntry(7, { ...baseInput, newTags: [3_000_000_000] })).toBeNull();
			expect(await service.createEntry(7, { ...baseInput, description: "a".repeat(256), newTags: [] })).toBeNull();
			expect(await service.createEntry(7, { ...baseInput, description: "hi\u0000x", newTags: [] })).toBeNull();
			expect(await service.createEntry(7, { ...baseInput, description: { bad: true } as unknown as string, newTags: [] })).toBeNull();
			expect(entryRepository.createEntry).not.toHaveBeenCalled();
		});

		it("reuses an exact Quick Entry match, including its tags", async () => {
			vi.mocked(entryRepository.getEntriesWithSameTimes).mockResolvedValue([
				repoEntry({ id: 20, description: baseInput.description }),
				repoEntry({ id: 21, description: baseInput.description }),
			]);
			vi.mocked(tagRepository.getTagDetailsForEntryIds).mockResolvedValue([
				{ entry_id: 20, tag_id: 10, name: "other", code: "O", color: "#000" },
				{ entry_id: 21, tag_id: 9, name: "t", code: "T", color: "#000" },
			]);

			expect(await service.createEntry(7, { ...baseInput, quickEntry: true })).toBe(21);
			expect(entryRepository.getEntriesWithSameTimes).toHaveBeenCalledWith(expect.objectContaining({
				user_id: 7, time_bucket_id: 5, start_time: baseInput.startTime, end_time: baseInput.endTime,
			}));
			expect(entryRepository.createEntry).not.toHaveBeenCalled();
		});

		it("preserves entries that differ by description or tag set", async () => {
			vi.mocked(entryRepository.getEntriesWithSameTimes).mockResolvedValue([
				repoEntry({ id: 20, description: "different" }),
				repoEntry({ id: 21, description: baseInput.description }),
			]);
			vi.mocked(tagRepository.getTagDetailsForEntryIds).mockResolvedValue([]);

			expect(await service.createEntry(7, { ...baseInput, quickEntry: true })).toBe(42);
			expect(tagRepository.getTagDetailsForEntryIds).toHaveBeenCalledWith([21]);
		});
	});

	describe("editEntry", () => {
		const baseInput = { id: 1, description: "new", timeBucketId: 11, startTime: T0, endTime: T0 + 100, newTags: [9] };

		beforeEach(() => {
			// Bucket ownership passes by default; individual tests override to exercise rejection.
			vi.mocked(bucketRepository.getBucketById).mockImplementation(async (bucketId: number) =>
				({ id: bucketId, name: "Work", code: "WRK", color: "#0f0", user_id: 7, deleted: false }));
			// The row is found as it was read, unless a test says otherwise, and
			// holds the times written (or, when left out, the ones it had).
			vi.mocked(entryRepository.updateEntry).mockImplementation(async (_id, fields, expected) =>
				fields.start_time != null && fields.end_time != null
					? { start_time: fields.start_time, end_time: fields.end_time }
					: expected ?? { start_time: 0, end_time: 100 });
		});

		it("refuses an edit that moves the entry outside the time bounds", async () => {
			vi.mocked(entryRepository.getEntryByIdUnscoped).mockResolvedValue(repoEntry({ start_time: T0, end_time: T0 + 100 }));
			vi.mocked(tagRepository.getTagsByIds).mockResolvedValue([]);

			expect((await service.editEntry(7, { id: 1, endTime: T0 + MAX_ENTRY_DURATION_SECONDS + 1, newTags: [] })).success).toBe(false);
			expect((await service.editEntry(7, { id: 1, startTime: 0, newTags: [] })).success).toBe(false);
			expect(entryRepository.updateEntry).not.toHaveBeenCalled();
		});

		// A timer left running is banked whole when it stops, so entries longer
		// than the cap exist. Their times can still be corrected, as long as the
		// entry does not get longer.
		it("lets an entry already longer than the cap be moved or shortened, but not lengthened", async () => {
			const start = T0 - 40 * 86400;
			vi.mocked(entryRepository.getEntryByIdUnscoped).mockResolvedValue(repoEntry({ start_time: start, end_time: T0 }));
			vi.mocked(tagRepository.getTagsByIds).mockResolvedValue([]);

			expect((await service.editEntry(7, { id: 1, startTime: start + 86400, newTags: [] })).success).toBe(true);
			expect((await service.editEntry(7, { id: 1, startTime: start - 3600, endTime: T0 - 3600, newTags: [] })).success).toBe(true);
			expect((await service.editEntry(7, { id: 1, startTime: start - 60, newTags: [] })).success).toBe(false);
			expect(entryRepository.updateEntry).toHaveBeenCalledTimes(2);
		});

		// Lengthening past the cap is allowed only because the entry was that
		// long when read; a concurrent edit may have shortened it since.
		it("refuses an over-cap edit when the entry no longer has the times it was checked against", async () => {
			const start = T0 - 40 * 86400;
			vi.mocked(entryRepository.getEntryByIdUnscoped).mockResolvedValue(repoEntry({ start_time: start, end_time: T0 }));
			vi.mocked(tagRepository.getTagsByIds).mockResolvedValue([]);
			vi.mocked(entryRepository.updateEntry).mockResolvedValue(null);

			expect((await service.editEntry(7, { id: 1, startTime: start + 86400, newTags: [] })).success).toBe(false);
			expect(entryRepository.updateEntry).toHaveBeenCalledWith(
				1,
				expect.objectContaining({ start_time: start + 86400, end_time: T0 }),
				{ start_time: start, end_time: T0 },
			);
			expect(tagRepository.deleteEntryTagsByEntryId).not.toHaveBeenCalled();
		});

		// The cache is cleared inside the write's transaction, under the
		// account's cache lock, and rebuilt when next read: nothing is
		// recomputed as part of the edit.
		it("clears the days of the interval read and of the one requested, after the write", async () => {
			const day = 86400;
			vi.mocked(entryRepository.getEntryById).mockResolvedValue(repoEntry({ start_time: T0, end_time: T0 + 100 }));
			vi.mocked(entryRepository.getEntryByIdUnscoped).mockResolvedValue(repoEntry({ start_time: T0, end_time: T0 + 100 }));
			vi.mocked(tagRepository.getTagsByIds).mockResolvedValue([]);
			vi.mocked(entryRepository.updateEntry).mockResolvedValue({ start_time: T0 - 5 * day, end_time: T0 - 5 * day + 100 });
			const order: string[] = [];
			vi.mocked(dayRecordRepository.invalidateCache).mockImplementation(async () => { order.push("clear"); });
			vi.mocked(entryRepository.updateEntry).mockImplementation(async () => { order.push("write"); return { start_time: T0 - 5 * day, end_time: T0 - 5 * day + 100 }; });

			expect((await service.editEntry(7, { id: 1, startTime: T0 - 5 * day, endTime: T0 - 5 * day + 100, newTags: [] })).success).toBe(true);

			const utcDate = (epoch: number) => DateTime.fromSeconds(epoch, { zone: "utc" }).toISODate();
			expect(dayRecordRepository.invalidateCache).toHaveBeenCalledWith(7, expect.arrayContaining([utcDate(T0), utcDate(T0 - 5 * day)]));
			expect(order).toEqual(["write", "clear"]);
		});

		// A legacy entry can span years: its days are one run, cleared by
		// range rather than listed day by day.
		it("clears an over-cap entry's days by range", async () => {
			const day = 86400;
			const start = T0 - 400 * day;
			vi.mocked(entryRepository.getEntryById).mockResolvedValue(repoEntry({ start_time: start, end_time: T0 - 300 * day }));
			vi.mocked(entryRepository.getEntryByIdUnscoped).mockResolvedValue(repoEntry({ start_time: start, end_time: T0 - 300 * day }));
			vi.mocked(tagRepository.getTagsByIds).mockResolvedValue([]);
			vi.mocked(entryRepository.updateEntry).mockResolvedValue({ start_time: start, end_time: T0 - 300 * day });

			expect((await service.editEntry(7, { id: 1, description: "renamed", newTags: [] })).success).toBe(true);

			const utcDate = (epoch: number) => DateTime.fromSeconds(epoch, { zone: "utc" }).toISODate();
			expect(vi.mocked(dayRecordRepository.deleteDayRecordsBetween).mock.calls).toEqual([
				[7, utcDate(start), utcDate(T0 - 300 * day)],
			]);
			expect(dayRecordRepository.invalidateCache).not.toHaveBeenCalled();
		});

		it.each([["far future", 1e15], ["beyond a PostgreSQL date", 1e12], ["the epoch", 0]])("preserves the cache when it refuses a move to %s", async (_label, startTime) => {
			vi.mocked(entryRepository.getEntryById).mockResolvedValue(repoEntry({ start_time: T0, end_time: T0 + 100 }));
			vi.mocked(entryRepository.getEntryByIdUnscoped).mockResolvedValue(repoEntry({ start_time: T0, end_time: T0 + 100 }));
			vi.mocked(tagRepository.getTagsByIds).mockResolvedValue([]);

			expect((await service.editEntry(7, { id: 1, startTime, endTime: startTime + 60, newTags: [] })).success).toBe(false);

			expect(dayRecordRepository.deleteDayRecordsBetween).not.toHaveBeenCalled();
			expect(dayRecordRepository.invalidateCache).not.toHaveBeenCalled();
		});

		it("names no days to clear for a create the bounds refuse", async () => {
			expect(await service.createEntry(7, { timeBucketId: 5, startTime: 0, endTime: 4_000_000_000, newTags: [] })).toBeNull();
			expect(dayRecordRepository.invalidateCache).not.toHaveBeenCalled();
			expect(dayRecordRepository.deleteDayRecordsBetween).not.toHaveBeenCalled();
		});

		// Another edit may have moved the entry since it was read: the write
		// goes through only over the times this edit checked.
		it("refuses a move when the entry no longer has the times it was read with", async () => {
			vi.mocked(entryRepository.getEntryByIdUnscoped).mockResolvedValue(repoEntry({ start_time: T0, end_time: T0 + 100 }));
			vi.mocked(tagRepository.getTagsByIds).mockResolvedValue([]);
			vi.mocked(entryRepository.updateEntry).mockResolvedValue(null);

			expect((await service.editEntry(7, { id: 1, startTime: T0 + 10, endTime: T0 + 200, newTags: [] })).success).toBe(false);
			expect(entryRepository.updateEntry).toHaveBeenCalledWith(1, expect.anything(), { start_time: T0, end_time: T0 + 100 });
		});

		it("still edits the description of an entry stored before the bounds existed", async () => {
			// A 40-day banked timer from 1999: out of bounds, but its times stay put.
			vi.mocked(entryRepository.getEntryByIdUnscoped).mockResolvedValue(
				repoEntry({ start_time: EARLIEST_ENTRY_TIME - 40 * 86400, end_time: EARLIEST_ENTRY_TIME }),
			);
			vi.mocked(tagRepository.getTagsByIds).mockResolvedValue([]);

			expect((await service.editEntry(7, { id: 1, description: "renamed", newTags: [] })).success).toBe(true);
			expect(entryRepository.updateEntry).toHaveBeenCalledTimes(1);
		});

		it("returns false when the bucket does not belong to the user", async () => {
			vi.mocked(entryRepository.getEntryByIdUnscoped).mockResolvedValue(repoEntry());
			vi.mocked(tagRepository.getTagsByIds).mockResolvedValue([{ id: 9, name: "t", code: "T", color: "#000", user_id: 7 }]);
			vi.mocked(bucketRepository.getBucketById).mockResolvedValue(null);

			expect((await service.editEntry(7, baseInput)).success).toBe(false);
			expect(bucketRepository.getBucketById).toHaveBeenCalledWith(11, 7);
			expect(entryRepository.updateEntry).not.toHaveBeenCalled();
		});

		it("returns false when the entry does not exist", async () => {
			vi.mocked(entryRepository.getEntryByIdUnscoped).mockResolvedValue(null);
			vi.mocked(tagRepository.getTagsByIds).mockResolvedValue([{ id: 9, name: "t", code: "T", color: "#000", user_id: 7 }]);

			expect((await service.editEntry(7, baseInput)).success).toBe(false);
			expect(entryRepository.updateEntry).not.toHaveBeenCalled();
		});

		it("returns false when the entry belongs to another user", async () => {
			vi.mocked(entryRepository.getEntryByIdUnscoped).mockResolvedValue(repoEntry({ user_id: 999 }));
			vi.mocked(tagRepository.getTagsByIds).mockResolvedValue([{ id: 9, name: "t", code: "T", color: "#000", user_id: 7 }]);

			expect((await service.editEntry(7, baseInput)).success).toBe(false);
			expect(entryRepository.updateEntry).not.toHaveBeenCalled();
		});

		it("returns false when some requested tags do not belong to the user", async () => {
			vi.mocked(entryRepository.getEntryByIdUnscoped).mockResolvedValue(repoEntry());
			vi.mocked(tagRepository.getTagsByIds).mockResolvedValue([]); // requested [9] but none resolved

			expect((await service.editEntry(7, baseInput)).success).toBe(false);
			expect(entryRepository.updateEntry).not.toHaveBeenCalled();
		});

		it("returns false when the edit would store an end at or before its start", async () => {
			vi.mocked(entryRepository.getEntryByIdUnscoped).mockResolvedValue(repoEntry());
			vi.mocked(tagRepository.getTagsByIds).mockResolvedValue([{ id: 9, name: "t", code: "T", color: "#000", user_id: 7 }]);

			expect((await service.editEntry(7, { ...baseInput, startTime: T0 + 100, endTime: T0 })).success).toBe(false);
			expect((await service.editEntry(7, { ...baseInput, startTime: T0 + 100, endTime: T0 + 100 })).success).toBe(false);
			expect(entryRepository.updateEntry).not.toHaveBeenCalled();
			expect(transactionManager.run).not.toHaveBeenCalled();
		});

		it("resolves an omitted side against the stored entry before judging the interval", async () => {
			// Only one end is supplied, so the interval that would be stored is
			// the new value against the row's own other end.
			vi.mocked(entryRepository.getEntryByIdUnscoped).mockResolvedValue(repoEntry({ start_time: 0, end_time: 100 }));
			vi.mocked(tagRepository.getTagsByIds).mockResolvedValue([]);

			expect((await service.editEntry(7, { id: 1, startTime: 200, newTags: [] })).success).toBe(false);
			expect((await service.editEntry(7, { id: 1, endTime: -5, newTags: [] })).success).toBe(false);
			expect(entryRepository.updateEntry).not.toHaveBeenCalled();
		});

		it("updates the entry, replaces its tags, without eagerly calculating day records", async () => {
			vi.mocked(entryRepository.getEntryById).mockResolvedValue(repoEntry());
			vi.mocked(entryRepository.getEntryByIdUnscoped).mockResolvedValue(repoEntry());
			vi.mocked(tagRepository.getTagsByIds).mockResolvedValue([{ id: 9, name: "t", code: "T", color: "#000", user_id: 7 }]);

			const result = await service.editEntry(7, baseInput);

			expect(result).toEqual({ success: true });
			expect(entryRepository.updateEntry).toHaveBeenCalledWith(1, {
				description: "new",
				start_time: T0,
				end_time: T0 + 100,
				time_bucket_id: 11,
			}, { start_time: 0, end_time: 100 });
			expect(tagRepository.deleteEntryTagsByEntryId).toHaveBeenCalledWith(1);
			expect(tagRepository.createEntryTags).toHaveBeenCalledWith(1, [9]);
			expect(transactionManager.run).toHaveBeenCalledTimes(1);
			// The entry's days are cleared, to be rebuilt when next read.
			expect(dayRecordRepository.invalidateCache).toHaveBeenCalledWith(7, expect.arrayContaining([DateTime.fromSeconds(T0, { zone: "utc" }).toISODate()]));
		});

		it("falls back to the existing values and skips tag creation when newTags is empty", async () => {
			vi.mocked(entryRepository.getEntryByIdUnscoped).mockResolvedValue(repoEntry());
			vi.mocked(tagRepository.getTagsByIds).mockResolvedValue([]);

			const result = await service.editEntry(7, { id: 1, newTags: [] });

			expect(result).toEqual({ success: true });
			// Unchanged times are left out, so the write cannot put back stale ones.
			expect(entryRepository.updateEntry).toHaveBeenCalledWith(1, {
				description: "old",
				time_bucket_id: 5,
			}, undefined);
			expect(tagRepository.createEntryTags).not.toHaveBeenCalled();
		});
		// #292: a description edit made on one device must not put back the
		// bucket or tags another device changed since it read the entry.
		describe("with what the client read (expected)", () => {
			beforeEach(() => {
				vi.mocked(entryRepository.getEntryByIdUnscoped).mockResolvedValue(repoEntry({ start_time: T0, end_time: T0 + 100 }));
				vi.mocked(tagRepository.getTagsByIds).mockResolvedValue([]);
				vi.mocked(tagRepository.getEntryTagsByEntryId).mockResolvedValue([{ entry_id: 1, tag_id: 3 }]);
			});

			it("leaves the tags alone when newTags is omitted", async () => {
				expect(await service.editEntry(7, { id: 1, description: "note", expected: { description: "old" } })).toEqual({ success: true });

				expect(tagRepository.getTagsByIds).not.toHaveBeenCalled();
				expect(tagRepository.deleteEntryTagsByEntryId).not.toHaveBeenCalled();
				expect(tagRepository.createEntryTags).not.toHaveBeenCalled();
				expect(entryRepository.updateEntry).toHaveBeenCalledWith(1, { description: "note", time_bucket_id: 5 }, undefined);
			});

			it.each([
				["description", { description: "something else" }],
				["bucket", { timeBucketId: 6 }],
				["start", { startTime: T0 - 60 }],
				["end", { endTime: T0 + 60 }],
				["tags", { tagIds: [4] }],
			])("refuses as a conflict when the %s changed since it was read", async (_field, expected) => {
				expect(await service.editEntry(7, { id: 1, description: "note", expected })).toEqual({ success: false, reason: "conflict" });

				expect(entryRepository.updateEntry).not.toHaveBeenCalled();
				expect(tagRepository.deleteEntryTagsByEntryId).not.toHaveBeenCalled();
				expect(dayRecordRepository.invalidateCache).not.toHaveBeenCalled();
			});

			it("goes through when every field it read is still stored, tags in any order", async () => {
				vi.mocked(tagRepository.getEntryTagsByEntryId).mockResolvedValue([{ entry_id: 1, tag_id: 3 }, { entry_id: 1, tag_id: 8 }]);

				const result = await service.editEntry(7, {
					id: 1,
					description: "note",
					expected: { description: "old", timeBucketId: 5, startTime: T0, endTime: T0 + 100, tagIds: [8, 3] },
				});
				expect(result).toEqual({ success: true });
			});

			it("takes a missing description for an empty one", async () => {
				vi.mocked(entryRepository.getEntryByIdUnscoped).mockResolvedValue(repoEntry({ description: null }));

				expect(await service.editEntry(7, { id: 1, description: "note", expected: { description: "" } })).toEqual({ success: true });
			});
		});

		describe("legacy entries with more than 100 tags", () => {
			const legacyTags = Array.from({ length: 105 }, (_, i) => i + 1);
			const legacyRows = legacyTags.map((tag_id, index) => ({ id: index + 1, entry_id: 1, tag_id }));

			it("allows resubmitting an unchanged stored tag set above 100 without querying getTagsByIds or rewriting tags", async () => {
				vi.mocked(entryRepository.getEntryByIdUnscoped).mockResolvedValue(repoEntry());
				vi.mocked(tagRepository.getEntryTagsByEntryId).mockResolvedValue(legacyRows);

				const result = await service.editEntry(7, {
					id: 1,
					description: "edited",
					newTags: [...legacyTags].reverse(),
				});

				expect(result).toEqual({ success: true });
				expect(tagRepository.getTagsByIds).not.toHaveBeenCalled();
				expect(tagRepository.deleteEntryTagsByEntryId).not.toHaveBeenCalled();
				expect(tagRepository.createEntryTags).not.toHaveBeenCalled();
				expect(entryRepository.updateEntry).toHaveBeenCalled();
			});

			it("refuses a changed tag set above 100 without calling getTagsByIds or updating the entry", async () => {
				vi.mocked(entryRepository.getEntryByIdUnscoped).mockResolvedValue(repoEntry());
				vi.mocked(tagRepository.getEntryTagsByEntryId).mockResolvedValue(legacyRows);

				const result = await service.editEntry(7, {
					id: 1,
					newTags: [...legacyTags, 999],
				});

				expect(result).toEqual({ success: false, reason: "invalid" });
				expect(tagRepository.getTagsByIds).not.toHaveBeenCalled();
				expect(entryRepository.updateEntry).not.toHaveBeenCalled();
			});

			it("allows reducing a >100-tag entry to <=100 tags when expectedTags matches the stored set", async () => {
				vi.mocked(entryRepository.getEntryByIdUnscoped).mockResolvedValue(repoEntry());
				vi.mocked(tagRepository.getEntryTagsByEntryId).mockResolvedValue(legacyRows);
				vi.mocked(tagRepository.getTagsByIds).mockResolvedValue([
					{ id: 1, user_id: 7, name: "A", code: "A", color: "#fff", deleted: false },
					{ id: 2, user_id: 7, name: "B", code: "B", color: "#fff", deleted: false },
				]);

				const result = await service.editEntry(7, {
					id: 1,
					newTags: [1, 2],
					expected: { tagIds: legacyTags },
				});

				expect(result).toEqual({ success: true });
				expect(tagRepository.deleteEntryTagsByEntryId).toHaveBeenCalledWith(1);
				expect(tagRepository.createEntryTags).toHaveBeenCalledWith(1, [1, 2]);
			});
		});
	});

	describe("splitEntry", () => {
		const input = { id: 1, splitTimestamp: 60, firstTimeBucketId: 8, secondTimeBucketId: 9 };

		beforeEach(() => {
			// Bucket ownership passes by default; individual tests override to exercise rejection.
			vi.mocked(bucketRepository.getBucketById).mockImplementation(async (bucketId: number) =>
				({ id: bucketId, name: "Work", code: "WRK", color: "#0f0", user_id: 7, deleted: false }));
		});

		it("returns false when a provided bucket does not belong to the user", async () => {
			vi.mocked(entryRepository.getEntryByIdUnscoped).mockResolvedValue(repoEntry());
			vi.mocked(bucketRepository.getBucketById).mockResolvedValue(null);

			expect(await service.splitEntry(7, input)).toBe(false);
			expect(entryRepository.createEntry).not.toHaveBeenCalled();
			expect(entryRepository.deleteEntryByIdUnscoped).not.toHaveBeenCalled();
		});

		it("returns false when the entry does not exist", async () => {
			vi.mocked(entryRepository.getEntryByIdUnscoped).mockResolvedValue(null);
			expect(await service.splitEntry(7, input)).toBe(false);
			expect(entryRepository.createEntry).not.toHaveBeenCalled();
		});

		it("returns false when the entry belongs to another user", async () => {
			vi.mocked(entryRepository.getEntryByIdUnscoped).mockResolvedValue(repoEntry({ user_id: 999 }));
			expect(await service.splitEntry(7, input)).toBe(false);
			expect(entryRepository.createEntry).not.toHaveBeenCalled();
		});

		it("returns false when the split point lies outside the entry", async () => {
			vi.mocked(entryRepository.getEntryByIdUnscoped).mockResolvedValue(repoEntry({ start_time: 0, end_time: 100 }));

			expect(await service.splitEntry(7, { ...input, splitTimestamp: -1 })).toBe(false);
			expect(await service.splitEntry(7, { ...input, splitTimestamp: 101 })).toBe(false);
			expect(entryRepository.createEntry).not.toHaveBeenCalled();
			expect(entryRepository.deleteEntryByIdUnscoped).not.toHaveBeenCalled();
			expect(transactionManager.run).not.toHaveBeenCalled();
		});

		it("returns false when the split point sits on either edge of the entry", async () => {
			// An edge split leaves one half zero-length, which `createEntry` refuses.
			vi.mocked(entryRepository.getEntryByIdUnscoped).mockResolvedValue(repoEntry({ start_time: 0, end_time: 100 }));

			expect(await service.splitEntry(7, { ...input, splitTimestamp: 0 })).toBe(false);
			expect(await service.splitEntry(7, { ...input, splitTimestamp: 100 })).toBe(false);
			expect(entryRepository.createEntry).not.toHaveBeenCalled();
		});

		it("gives each half its own provided bucket and description, copies tags, and deletes the original", async () => {
			vi.mocked(entryRepository.getEntryByIdUnscoped).mockResolvedValue(repoEntry({ start_time: 0, end_time: 100, time_bucket_id: 5, description: "old" }));
			vi.mocked(tagRepository.getEntryTagsByEntryId).mockResolvedValue([{ id: 1, entry_id: 1, tag_id: 3 }]);
			vi.mocked(entryRepository.createEntry).mockResolvedValueOnce(201).mockResolvedValueOnce(202);

			const result = await service.splitEntry(7, { ...input, firstDescription: "first", secondDescription: "second" });

			expect(result).toBe(true);
			// Explicit per-half values win over the original entry's bucket/description.
			expect(entryRepository.createEntry).toHaveBeenNthCalledWith(1, {
				user_id: 7,
				time_bucket_id: 8,
				description: "first",
				start_time: 0,
				end_time: 60,
			});
			expect(entryRepository.createEntry).toHaveBeenNthCalledWith(2, {
				user_id: 7,
				time_bucket_id: 9,
				description: "second",
				start_time: 60,
				end_time: 100,
			});
			expect(tagRepository.createEntryTags).toHaveBeenCalledWith(201, [3]);
			expect(tagRepository.createEntryTags).toHaveBeenCalledWith(202, [3]);
			expect(tagRepository.deleteEntryTagsByEntryId).toHaveBeenCalledWith(1);
			expect(entryRepository.deleteEntryByIdUnscoped).toHaveBeenCalledWith(1);
			expect(transactionManager.run).toHaveBeenCalledTimes(1);
		});

		it("falls back to the original bucket and description for the half that provides neither", async () => {
			vi.mocked(entryRepository.getEntryByIdUnscoped).mockResolvedValue(repoEntry({ start_time: 0, end_time: 100, time_bucket_id: 5, description: "old" }));
			vi.mocked(tagRepository.getEntryTagsByEntryId).mockResolvedValue([]);
			vi.mocked(entryRepository.createEntry).mockResolvedValueOnce(201).mockResolvedValueOnce(202);

			const result = await service.splitEntry(7, { id: 1, splitTimestamp: 60, secondTimeBucketId: 9, secondDescription: "second" });

			expect(result).toBe(true);
			expect(entryRepository.createEntry).toHaveBeenNthCalledWith(1, {
				user_id: 7,
				time_bucket_id: 5,
				description: "old",
				start_time: 0,
				end_time: 60,
			});
			expect(entryRepository.createEntry).toHaveBeenNthCalledWith(2, {
				user_id: 7,
				time_bucket_id: 9,
				description: "second",
				start_time: 60,
				end_time: 100,
			});
		});
	});

	describe("deleteEntryById", () => {
		it("returns false when the entry does not exist", async () => {
			vi.mocked(entryRepository.getEntryById).mockResolvedValue(null);

			expect(await service.deleteEntryById(1, 7)).toBe(false);
			expect(tagRepository.deleteEntryTagsByEntryId).not.toHaveBeenCalled();
			expect(entryRepository.deleteEntryById).not.toHaveBeenCalled();
		});

		it("deletes the entry's tags and the entry when both succeed", async () => {
			vi.mocked(entryRepository.getEntryById).mockResolvedValue(repoEntry());
			vi.mocked(tagRepository.deleteEntryTagsByEntryId).mockResolvedValue(true);
			vi.mocked(entryRepository.deleteEntryById).mockResolvedValue(true);

			expect(await service.deleteEntryById(1, 7)).toBe(true);
			expect(tagRepository.deleteEntryTagsByEntryId).toHaveBeenCalledWith(1);
			expect(entryRepository.deleteEntryById).toHaveBeenCalledWith(1, 7);
		});

		it("short-circuits and does not delete the entry when tag deletion fails", async () => {
			vi.mocked(entryRepository.getEntryById).mockResolvedValue(repoEntry());
			vi.mocked(tagRepository.deleteEntryTagsByEntryId).mockResolvedValue(false);

			expect(await service.deleteEntryById(1, 7)).toBe(false);
			expect(entryRepository.deleteEntryById).not.toHaveBeenCalled();
		});
	});
});
