import { describe, it, expect } from "vitest";
import { DateTime, Settings } from "luxon";
import {
	DEFAULT_DATE_RANGE,
	formatDateRange,
	parseDateRangeConfig,
	resolveDateRange,
	type DateRangeConfig,
} from "~~/shared/widgets/dateRange";

describe("resolveDateRange", () => {
	// A fixed "now" so preset resolution is deterministic. 2026-06-23 is a Tuesday.
	const now = DateTime.fromObject({ year: 2026, month: 6, day: 23, hour: 14 });

	it("resolves the default range to the current month", () => {
		const { start, end } = resolveDateRange(DEFAULT_DATE_RANGE, now);
		expect(start.toISODate()).toBe("2026-06-01");
		expect(end.toISODate()).toBe("2026-06-30");
	});

	it("resolves the 'today' preset and fixed dates", () => {
		const config: DateRangeConfig = {
			start: { kind: "preset", preset: "today" },
			end: { kind: "fixed", date: "2026-07-15" },
		};
		const { start, end } = resolveDateRange(config, now);
		expect(start.toISODate()).toBe("2026-06-23");
		expect(end.toISODate()).toBe("2026-07-15");
	});

	it("TZ-7: fixed widget dates keep their literal labels in browsers that skipped the date", () => {
		const previousZone = Settings.defaultZone;
		Settings.defaultZone = "Pacific/Apia";
		try {
			const config: DateRangeConfig = {
				start: { kind: "fixed", date: "2011-12-30" },
				end: { kind: "fixed", date: "2011-12-30" },
			};
			const { start, end } = resolveDateRange(config, now.setZone("America/New_York"));
			expect([start.toISODate(), end.toISODate()]).toEqual(["2011-12-30", "2011-12-30"]);
		} finally {
			Settings.defaultZone = previousZone;
		}
	});

	it("resolves year presets relative to now", () => {
		const config: DateRangeConfig = {
			start: { kind: "preset", preset: "start-of-year" },
			end: { kind: "preset", preset: "end-of-year" },
		};
		const { start, end } = resolveDateRange(config, now);
		expect(start.toISODate()).toBe("2026-01-01");
		expect(end.toISODate()).toBe("2026-12-31");
	});

	it("resolves week presets relative to now", () => {
		const config: DateRangeConfig = {
			start: { kind: "preset", preset: "start-of-week" },
			end: { kind: "preset", preset: "end-of-week" },
		};
		const { start, end } = resolveDateRange(config, now);
		// Sunday-based week containing Tue 2026-06-23: Sun 2026-06-21 → Sat 2026-06-27.
		expect(start.toISODate()).toBe("2026-06-21");
		expect(end.toISODate()).toBe("2026-06-27");
	});

	it("treats Sunday as the start of its own week", () => {
		// 2026-06-21 is a Sunday — start-of-week should be that same day, not 6 days back.
		const sunday = DateTime.fromObject({ year: 2026, month: 6, day: 21, hour: 9 });
		const config: DateRangeConfig = {
			start: { kind: "preset", preset: "start-of-week" },
			end: { kind: "preset", preset: "end-of-week" },
		};
		const { start, end } = resolveDateRange(config, sunday);
		expect(start.toISODate()).toBe("2026-06-21");
		expect(end.toISODate()).toBe("2026-06-27");
	});

	it("resolves fixed calendar dates in UTC so host DST or date-line zones cannot shift them", () => {
		const config: DateRangeConfig = {
			start: { kind: "fixed", date: "2024-03-30" },
			end: { kind: "fixed", date: "2024-09-08" },
		};
		const { start, end } = resolveDateRange(
			config,
			DateTime.fromISO("2024-03-30T12:00:00", { zone: "America/Nuuk" }),
		);
		expect(start.toISODate()).toBe("2024-03-30");
		expect(end.toISODate()).toBe("2024-09-08");
		expect(start.zoneName).toBe("UTC");
		expect(end.zoneName).toBe("UTC");
	});
});

describe("formatDateRange", () => {
	it("omits the start year when both bounds share it", () => {
		const start = DateTime.fromObject({ year: 2026, month: 6, day: 1 });
		const end = DateTime.fromObject({ year: 2026, month: 6, day: 30 });
		expect(formatDateRange(start, end)).toBe("Jun 1 – Jun 30, 2026");
	});

	it("shows both years when they differ", () => {
		const start = DateTime.fromObject({ year: 2025, month: 12, day: 20 });
		const end = DateTime.fromObject({ year: 2026, month: 1, day: 5 });
		expect(formatDateRange(start, end)).toBe("Dec 20, 2025 – Jan 5, 2026");
	});
});

describe("parseDateRangeConfig", () => {
	it("accepts a well-formed config", () => {
		const config = {
			start: { kind: "preset", preset: "start-of-month" },
			end: { kind: "fixed", date: "2026-06-23" },
		};
		expect(parseDateRangeConfig(config)).toEqual(config);
	});

	it("rejects an unknown preset", () => {
		expect(() =>
			parseDateRangeConfig({
				start: { kind: "preset", preset: "yesteryear" },
				end: { kind: "preset", preset: "today" },
			}),
		).toThrow();
	});

	it("rejects a non-ISO fixed date", () => {
		expect(() =>
			parseDateRangeConfig({
				start: { kind: "fixed", date: "06/23/2026" },
				end: { kind: "preset", preset: "today" },
			}),
		).toThrow();
	});

	it("rejects a missing bound", () => {
		expect(() => parseDateRangeConfig({ start: { kind: "preset", preset: "today" } })).toThrow();
	});

	it("rejects partial or week ISO dates and array inputs", () => {
		expect(() => parseDateRangeConfig([])).toThrow();
		expect(() =>
			parseDateRangeConfig({
				start: { kind: "fixed", date: "2026" },
				end: { kind: "preset", preset: "today" },
			}),
		).toThrow();
		expect(() =>
			parseDateRangeConfig({
				start: { kind: "fixed", date: "2026-W01-1" },
				end: { kind: "preset", preset: "today" },
			}),
		).toThrow();
	});

	it("canonicalizes legacy date-bearing ISO variants without zones only when opted in", () => {
		expect(
			parseDateRangeConfig(
				{
					start: { kind: "fixed", date: "2026-W01-1" },
					end: { kind: "fixed", date: "2026-01-31" },
				},
				{ canonicalizeLegacyDates: true },
			),
		).toEqual({
			start: { kind: "fixed", date: "2025-12-29" },
			end: { kind: "fixed", date: "2026-01-31" },
		});

		expect(
			parseDateRangeConfig(
				{
					start: { kind: "fixed", date: "2026-001" },
					end: { kind: "fixed", date: "20260131" },
				},
				{ canonicalizeLegacyDates: true },
			),
		).toEqual({
			start: { kind: "fixed", date: "2026-01-01" },
			end: { kind: "fixed", date: "2026-01-31" },
		});

		expect(
			parseDateRangeConfig(
				{
					start: { kind: "fixed", date: "+002026-01-01" },
					end: { kind: "fixed", date: "+0020260131" },
				},
				{ canonicalizeLegacyDates: true },
			),
		).toEqual({
			start: { kind: "fixed", date: "2026-01-01" },
			end: { kind: "fixed", date: "2026-01-31" },
		});

		expect(
			parseDateRangeConfig(
				{
					start: { kind: "fixed", date: "2026-01-01T12:00:00" },
					end: { kind: "fixed", date: "2026-01" },
				},
				{ canonicalizeLegacyDates: true },
			),
		).toEqual({
			start: { kind: "fixed", date: "2026-01-01" },
			end: { kind: "fixed", date: "2026-01-01" },
		});

		expect(
			parseDateRangeConfig(
				{
					start: { kind: "fixed", date: "2026-W01" },
					end: { kind: "fixed", date: "2026" },
				},
				{ canonicalizeLegacyDates: true },
			),
		).toEqual({
			start: { kind: "fixed", date: "2025-12-29" },
			end: { kind: "fixed", date: "2026-01-01" },
		});

		// A legacy local date-time falling inside a midnight DST spring-forward gap
		// (e.g. America/Nuuk on 2024-03-30T23:30:00) keeps its literal calendar date
		// rather than shifting a day based on the viewer's host timezone.
		expect(
			parseDateRangeConfig(
				{
					start: { kind: "fixed", date: "2024-03-30T23:30:00" },
					end: { kind: "fixed", date: "2024-03-31" },
				},
				{ canonicalizeLegacyDates: true },
			),
		).toEqual({
			start: { kind: "fixed", date: "2024-03-30" },
			end: { kind: "fixed", date: "2024-03-31" },
		});

		// Strict writes still reject signed 6-digit years, local date-times, and partial dates.
		for (const date of ["+002026-01-01", "2026-01-01T12:00:00", "2026-01", "2026-W01"]) {
			expect(() =>
				parseDateRangeConfig({
					start: { kind: "fixed", date },
					end: { kind: "fixed", date: "2026-01-31" },
				}),
			).toThrow();
		}

		// Legacy read path still rejects out-of-range signed years, invalid calendar dates,
		// time-only strings, and zoned timestamps whose calendar date depends on timezone.
		for (const date of [
			"-000001-01-01",
			"+012026-01-01",
			"2025-W53-1",
			"12:00:00",
			"2026-01-01T23:30:00Z",
			"2026-01-01T00:30:00+02:00",
		]) {
			expect(() =>
				parseDateRangeConfig(
					{
						start: { kind: "fixed", date },
						end: { kind: "fixed", date: "2026-01-31" },
					},
					{ canonicalizeLegacyDates: true },
				),
			).toThrow();
		}
	});

	it("does not throw TypeError when formatting invalid non-primitive bound values", () => {
		const unstringifiable = { toString: null };
		for (const start of [
			{ kind: unstringifiable },
			{ kind: "preset", preset: unstringifiable },
			{ kind: "fixed", date: unstringifiable },
		]) {
			try {
				parseDateRangeConfig({ start, end: { kind: "preset", preset: "today" } });
				expect.unreachable("expected parseDateRangeConfig to throw");
			} catch (error) {
				expect(error).toBeInstanceOf(Error);
				expect(error).not.toBeInstanceOf(TypeError);
			}
		}
	});
});
