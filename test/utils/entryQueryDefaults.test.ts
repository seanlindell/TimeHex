import { DateTime } from "luxon";
import { describe, expect, it } from "vitest";
import {
	MAX_DURATION_PICKER_SECONDS,
	buildStoredCustomQuery,
	defaultEntryQueryRange,
	parseStoredCustomQuery,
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

	describe("saved query filters", () => {
		const form = {
			startTime: 1793505600,
			endTime: 1793512800.5,
			description: "focus",
			timeBucketIds: [4],
			minDuration: 600,
			maxDuration: MAX_DURATION_PICKER_SECONDS,
			tagIds: [2],
			matchRule: "bucket_and_all_tags",
		};

		it.each([undefined, 1, 3])("discards a stored query without version 2 (version %s)", (version) => {
			expect(parseStoredCustomQuery(JSON.stringify({ ...form, version }))).toBeNull();
		});

		it("discards malformed storage", () => {
			expect(parseStoredCustomQuery("{")).toBeNull();
		});

		it("round-trips concrete v2 bounds and duration limits without reinterpreting them", () => {
			const saved = buildStoredCustomQuery(form, "custom");
			expect(parseStoredCustomQuery(JSON.stringify(saved))).toEqual({
				...form,
				version: 2,
				rangeMode: "custom",
			});

			// Version 2 originally stored concrete bounds without a range mode.
			expect(parseStoredCustomQuery(JSON.stringify({ ...form, version: 2 }))).toEqual(saved);
		});

		it("persists a current-month selection without timestamps", () => {
			const saved = buildStoredCustomQuery(form, "current_month");
			expect(saved).not.toHaveProperty("startTime");
			expect(saved).not.toHaveProperty("endTime");
			expect(parseStoredCustomQuery(JSON.stringify(saved))).toEqual(saved);
		});
	});
});
