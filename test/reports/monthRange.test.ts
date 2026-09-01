import { describe, it, expect } from "vitest";
import { DateTime } from "luxon";
import { elapsedDaysInMonth, monthFromNow, monthRange } from "~~/shared/reports/monthRange";

describe("monthRange", () => {
	it("returns the inclusive ISO date range for a month", () => {
		expect(monthRange(2026, 6)).toEqual({ startDate: "2026-06-01", endDate: "2026-06-30" });
	});

	it("handles February in a leap year", () => {
		expect(monthRange(2028, 2)).toEqual({ startDate: "2028-02-01", endDate: "2028-02-29" });
	});
});

describe("account-zone dependence", () => {
	// The same instant read in different zones can fall on a different calendar
	// day/month — which is the whole bug. Each case builds `now` in the account
	// zone so the helpers see the account-local date, not UTC.

	it("uses the account-local month across a positive UTC offset (month rollover)", () => {
		// 2026-08-31 23:00 UTC is already 2026-09-01 08:00 in Tokyo (+9).
		const instant = "2026-08-31T23:00:00Z";
		const tokyoNow = DateTime.fromISO(instant, { zone: "Asia/Tokyo" });
		const utcNow = DateTime.fromISO(instant, { zone: "utc" });

		expect(monthFromNow(tokyoNow)).toEqual({ year: 2026, month: 9 });
		expect(elapsedDaysInMonth(2026, 9, tokyoNow)).toBe(1);

		// The unzoned (browser === UTC) reading disagrees — this is what we fixed.
		expect(monthFromNow(utcNow)).toEqual({ year: 2026, month: 8 });
		expect(elapsedDaysInMonth(2026, 8, utcNow)).toBe(31);
	});

	it("uses the account-local month across a negative UTC offset", () => {
		// 2026-09-01 04:00 UTC is still 2026-08-31 21:00 in Los Angeles (-7 DST).
		const laNow = DateTime.fromISO("2026-09-01T04:00:00Z", { zone: "America/Los_Angeles" });

		expect(monthFromNow(laNow)).toEqual({ year: 2026, month: 8 });
		expect(elapsedDaysInMonth(2026, 8, laNow)).toBe(31);
	});

	it("handles a year rollover across zones", () => {
		const instant = "2026-12-31T23:30:00Z";
		const tokyoNow = DateTime.fromISO(instant, { zone: "Asia/Tokyo" });
		const utcNow = DateTime.fromISO(instant, { zone: "utc" });

		expect(monthFromNow(tokyoNow)).toEqual({ year: 2027, month: 1 });
		expect(elapsedDaysInMonth(2027, 1, tokyoNow)).toBe(1);

		expect(monthFromNow(utcNow)).toEqual({ year: 2026, month: 12 });
		expect(elapsedDaysInMonth(2026, 12, utcNow)).toBe(31);
	});

	it("shifts by monthsAgo relative to the account-local month", () => {
		const tokyoNow = DateTime.fromISO("2026-08-31T23:00:00Z", { zone: "Asia/Tokyo" }); // Sep 2026
		expect(monthFromNow(tokyoNow, 1)).toEqual({ year: 2026, month: 8 });
		expect(monthFromNow(tokyoNow, 9)).toEqual({ year: 2025, month: 12 });
	});
});

describe("elapsedDaysInMonth", () => {
	it("returns the current day when now is inside the month", () => {
		// Spring-forward day in New York (2026-03-08); the elapsed count is still 8.
		const nyNow = DateTime.fromObject({ year: 2026, month: 3, day: 8, hour: 12 }, { zone: "America/New_York" });
		expect(elapsedDaysInMonth(2026, 3, nyNow)).toBe(8);
	});

	it("returns the full month length for a past or future month", () => {
		const now = DateTime.fromObject({ year: 2026, month: 6, day: 15 });
		expect(elapsedDaysInMonth(2026, 5, now)).toBe(31); // past
		expect(elapsedDaysInMonth(2026, 2, now)).toBe(28); // past, non-leap Feb
		expect(elapsedDaysInMonth(2026, 7, now)).toBe(31); // future
	});
});
