import { DateTime } from "luxon";
import { describe, expect, it } from "vitest";
import {
	CUSTOM_QUERY_STORAGE_VERSION,
	LEGACY_MAX_DURATION_SECONDS,
	defaultEntryQueryRange,
	migrateStoredCustomQuery,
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
		const currentRange = defaultEntryQueryRange(now);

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

			const restored = migrateStoredCustomQuery(legacy, currentRange, zone, now);

			expect(restored.startTime).toBe(currentRange.startTime);
			expect(restored.endTime).toBe(currentRange.endTime);
			expect(restored.maxDuration).toBeNull();
			expect(restored.description).toBe("focus");
			expect(restored.timeBucketIds).toEqual([4]);
			expect(restored.tagIds).toEqual([2]);
			expect(restored.matchRule).toBe("bucket_and_all_tags");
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

			const restored = migrateStoredCustomQuery(legacy, currentRange, zone, now);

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

			const restored = migrateStoredCustomQuery(legacy, currentRange, zone, now);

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

			const restored = migrateStoredCustomQuery(v2, currentRange, zone, now);

			expect(restored.maxDuration).toBe(LEGACY_MAX_DURATION_SECONDS);
		});
	});
});
