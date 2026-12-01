import { DateTime } from "luxon";
import { describe, expect, it } from "vitest";
import {
	CUSTOM_QUERY_STORAGE_VERSION,
	LEGACY_MAX_DURATION_SECONDS,
	defaultEntryQueryRange,
	detectLegacyPresetMonths,
	migrateStoredCustomQuery,
	monthRangeFromTimeline,
} from "~~/app/utils/entryQueryDefaults";
import { TimezoneTimeline } from "~~/app/utils/server/services/timezoneTimeline";

describe("entryQueryDefaults", () => {
	describe("defaultEntryQueryRange", () => {
		it("tiles October and November 2026 without a gap across America/Havana repeated midnight", () => {
			// On 2026-11-01 in America/Havana, 00:00 occurs twice: 04:00Z (CDT) and 05:00Z (CST).
			const octMid = DateTime.fromISO("2026-10-15T12:00:00", { zone: "America/Havana" });
			const novMid = DateTime.fromISO("2026-11-15T12:00:00", { zone: "America/Havana" });

			const oct = defaultEntryQueryRange(octMid);
			const nov = defaultEntryQueryRange(novMid);

			const firstNovMidnight = DateTime.fromISO("2026-11-01T04:00:00Z").toSeconds();
			expect(oct.endTime).toBe(firstNovMidnight);
			expect(nov.startTime).toBe(firstNovMidnight);
		});

		it("respects a mid-month timezone change when given the account TimezoneTimeline", () => {
			const oct1Ny = DateTime.fromISO("2026-10-01T00:00:00", { zone: "America/New_York" }).toSeconds();
			const nov15 = DateTime.fromISO("2026-11-15T12:00:00Z").toSeconds();
			const timeline = new TimezoneTimeline(
				[
					{ ChangedAt: oct1Ny, Zone: "America/New_York" },
					{ ChangedAt: nov15, Zone: "Asia/Tokyo" },
				],
				"Asia/Tokyo",
			);

			const nowTokyo = DateTime.fromISO("2026-11-20T12:00:00", { zone: "Asia/Tokyo" });
			const range = defaultEntryQueryRange(nowTokyo, timeline);

			expect(range.startTime).toBe(DateTime.fromISO("2026-11-01T00:00:00", { zone: "America/New_York" }).toSeconds());
			expect(range.endTime).toBe(DateTime.fromISO("2026-12-01T00:00:00", { zone: "Asia/Tokyo" }).toSeconds());
		});
	});

	describe("migrateStoredCustomQuery", () => {
		const zone = "America/New_York";
		const now = DateTime.fromISO("2026-11-15T12:00:00", { zone });
		const singleZoneTimeline = new TimezoneTimeline([], zone);
		const currentRange = defaultEntryQueryRange(now, singleZoneTimeline);
		const resolveSingleZone = (month: { year: number; month: number }) =>
			monthRangeFromTimeline(singleZoneTimeline, month.year, month.month);

		it("migrates legacy .999 month end and 86399 maxDuration while preserving explicit description and buckets", () => {
			const legacy = {
				startTime: now.startOf("month").toSeconds(),
				endTime: now.endOf("month").toSeconds(), // 23:59:59.999
				description: "focus",
				timeBucketIds: [4],
				minDuration: 0,
				maxDuration: LEGACY_MAX_DURATION_SECONDS,
				tagIds: [2],
				matchRule: "bucket_and_all_tags",
			};

			const restored = migrateStoredCustomQuery(legacy, resolveSingleZone, currentRange, zone);

			expect(restored.startTime).toBe(currentRange.startTime);
			expect(restored.endTime).toBe(currentRange.endTime);
			expect(restored.maxDuration).toBeNull();
			expect(restored.description).toBe("focus");
			expect(restored.timeBucketIds).toEqual([4]);
			expect(restored.tagIds).toEqual([2]);
			expect(restored.matchRule).toBe("bucket_and_all_tags");
		});

		it("preserves an explicitly edited Start Time when migrating a legacy .999 default End Time", () => {
			const customStart = DateTime.fromISO("2026-11-10T09:00:00", { zone }).toSeconds();
			const legacy = {
				startTime: customStart,
				endTime: now.endOf("month").toSeconds(), // 23:59:59.999
				minDuration: 0,
				maxDuration: LEGACY_MAX_DURATION_SECONDS,
				tagIds: [],
				matchRule: "bucket_or_all_tags",
			};

			const detected = detectLegacyPresetMonths(legacy, zone);
			expect(detected.startMonth).toBeNull();
			expect(detected.endMonth).toEqual({ year: 2026, month: 11 });

			const restored = migrateStoredCustomQuery(legacy, resolveSingleZone, currentRange, zone);

			expect(restored.startTime).toBe(customStart);
			expect(restored.endTime).toBe(currentRange.endTime);
			expect(restored.maxDuration).toBeNull();
		});

		it("resolves a historical saved month preset through the account TimezoneTimeline after a LA -> NY move", () => {
			const oct1La = DateTime.fromISO("2026-10-01T00:00:00", { zone: "America/Los_Angeles" }).toSeconds();
			const nov15 = DateTime.fromISO("2026-11-15T12:00:00Z").toSeconds();
			const travelTimeline = new TimezoneTimeline(
				[
					{ ChangedAt: oct1La, Zone: "America/Los_Angeles" },
					{ ChangedAt: nov15, Zone: "America/New_York" },
				],
				"America/New_York",
			);

			// Saved in November after moving to New York, then restored in December.
			const novInNy = DateTime.fromISO("2026-11-20T12:00:00", { zone: "America/New_York" });
			const legacy = {
				startTime: novInNy.startOf("month").toSeconds(), // 2026-11-01T04:00:00Z (NY)
				endTime: novInNy.endOf("month").toSeconds(), // 2026-11-30T23:59:59.999 (NY)
				minDuration: 0,
				maxDuration: LEGACY_MAX_DURATION_SECONDS,
				tagIds: [],
			};

			const detected = detectLegacyPresetMonths(legacy, "America/New_York");
			expect(detected.startMonth).toEqual({ year: 2026, month: 11 });
			expect(detected.endMonth).toEqual({ year: 2026, month: 11 });

			const decRange = monthRangeFromTimeline(travelTimeline, 2026, 12);
			const restored = migrateStoredCustomQuery(
				legacy,
				(month) => monthRangeFromTimeline(travelTimeline, month.year, month.month),
				decRange,
				"America/New_York",
			);

			// Timeline opens November in Los Angeles (07:00Z), not New York (04:00Z).
			expect(restored.startTime).toBe(DateTime.fromISO("2026-11-01T07:00:00Z").toSeconds());
			expect(restored.endTime).toBe(DateTime.fromISO("2026-12-01T05:00:00Z").toSeconds());
			expect(restored.maxDuration).toBeNull();
		});

		it("migrates legacy whole-second month-end 23:59:59 preset to the timeline-resolved month range", () => {
			const legacy = {
				startTime: Math.floor(now.startOf("month").toSeconds()),
				endTime: Math.floor(now.endOf("month").toSeconds()), // 23:59:59
				minDuration: 0,
				maxDuration: LEGACY_MAX_DURATION_SECONDS,
				tagIds: [],
				matchRule: "bucket_or_all_tags",
			};

			const restored = migrateStoredCustomQuery(legacy, resolveSingleZone, currentRange, zone);

			expect(restored.startTime).toBe(currentRange.startTime);
			expect(restored.endTime).toBe(currentRange.endTime);
			expect(restored.maxDuration).toBeNull();
		});

		it("preserves explicit custom range and explicit non-default maxDuration from a legacy save", () => {
			const explicitStart = DateTime.fromISO("2026-11-10T09:00:00", { zone }).toSeconds();
			const explicitEnd = DateTime.fromISO("2026-11-10T17:00:00", { zone }).toSeconds();
			const legacy = {
				startTime: explicitStart,
				endTime: explicitEnd,
				minDuration: 600,
				maxDuration: 7200,
				tagIds: [],
			};

			const detected = detectLegacyPresetMonths(legacy, zone);
			expect(detected).toEqual({ startMonth: null, endMonth: null, needsFallbackRange: false });

			const restored = migrateStoredCustomQuery(legacy, resolveSingleZone, currentRange, zone);

			expect(restored.startTime).toBe(explicitStart);
			expect(restored.endTime).toBe(explicitEnd);
			expect(restored.minDuration).toBe(600);
			expect(restored.maxDuration).toBe(7200);
		});

		it("preserves an explicit 86399 maxDuration saved by version 2", () => {
			const v2 = {
				version: CUSTOM_QUERY_STORAGE_VERSION,
				startTime: currentRange.startTime,
				endTime: currentRange.endTime,
				minDuration: 0,
				maxDuration: LEGACY_MAX_DURATION_SECONDS,
				tagIds: [],
			};

			const restored = migrateStoredCustomQuery(v2, resolveSingleZone, currentRange, zone);

			expect(restored.maxDuration).toBe(LEGACY_MAX_DURATION_SECONDS);
		});
	});
});
