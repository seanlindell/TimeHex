import { describe, it, expect, afterEach } from "vitest";
import { DateTime, Settings } from "luxon";
import fromObjectInZone from "~~/app/utils/fromObjectInZone";

/** Pretends the code is running at `iso`, which is what Luxon resolves ambiguity against. */
function runningAt(iso: string) {
	Settings.now = () => new Date(iso).valueOf();
}

afterEach(() => {
	Settings.now = () => Date.now();
});

/** 2026-11-01 01:30 EST — the second pass through New York's repeated hour. */
const REPEATED_HOUR_EST = DateTime.fromISO("2026-11-01T01:30:00-05:00").toSeconds();
/** The same wall clock an hour earlier, before the clocks went back. */
const REPEATED_HOUR_EDT = DateTime.fromISO("2026-11-01T01:30:00-04:00").toSeconds();

describe("fromObjectInZone", () => {
	it("reads wall-clock units in the given zone rather than the system's", () => {
		const values = { year: 2026, month: 8, day: 12, hour: 9, minute: 22, second: 26 };

		expect(fromObjectInZone(values, "Pacific/Honolulu").toISO())
			.toBe("2026-08-12T09:22:26.000-10:00");
		expect(fromObjectInZone(values, "America/New_York").toISO())
			.toBe("2026-08-12T09:22:26.000-04:00");
	});

	it("keeps an ambiguous wall clock on the offset it was already on", () => {
		const stored = DateTime.fromSeconds(REPEATED_HOUR_EST).setZone("America/New_York");
		const edited = {
			year: stored.year,
			month: stored.month,
			day: stored.day,
			hour: stored.hour,
			minute: stored.minute,
			second: 5,
		};

		// Editing only the seconds must move the entry by exactly those seconds.
		expect(fromObjectInZone(edited, "America/New_York", stored.offset).toSeconds())
			.toBe(REPEATED_HOUR_EST + 5);
	});

	// Luxon resolves a repeated wall clock against the zone's offset *now*, so
	// this is the season the suite happens to run in unless it is pinned down.
	it("resolves an ambiguous wall clock to the earlier offset whatever the season", () => {
		const values = { year: 2026, month: 11, day: 1, hour: 1, minute: 30, second: 0 };

		runningAt("2026-07-15T12:00:00Z");
		expect(fromObjectInZone(values, "America/New_York").toSeconds()).toBe(REPEATED_HOUR_EDT);

		runningAt("2026-01-15T12:00:00Z");
		expect(fromObjectInZone(values, "America/New_York").toSeconds()).toBe(REPEATED_HOUR_EDT);
	});

	it("holds an edit inside the repeated hour whatever the season", () => {
		const stored = DateTime.fromSeconds(REPEATED_HOUR_EST).setZone("America/New_York");
		const edited = {
			year: stored.year,
			month: stored.month,
			day: stored.day,
			hour: stored.hour,
			minute: stored.minute,
			second: 5,
		};

		for (const season of ["2026-07-15T12:00:00Z", "2026-01-15T12:00:00Z"]) {
			runningAt(season);
			expect(fromObjectInZone(edited, "America/New_York", stored.offset).toSeconds())
				.toBe(REPEATED_HOUR_EST + 5);
		}
	});

	it("ignores a preferred offset that does not describe the same wall clock", () => {
		// A summer offset carried over while editing a midwinter date: the winter
		// wall clock is unambiguous, so the preference must not shift the instant.
		const values = { year: 2026, month: 1, day: 15, hour: 9, minute: 0, second: 0 };
		const summerOffset = -240;

		expect(fromObjectInZone(values, "America/New_York", summerOffset).toISO())
			.toBe("2026-01-15T09:00:00.000-05:00");
	});

	// 2026-03-08 02:30 never happens in New York; the clocks jump 02:00 to 03:00.
	it("shifts a wall clock the zone skips forward past the gap", () => {
		const values = { year: 2026, month: 3, day: 8, hour: 2, minute: 30, second: 0 };

		expect(fromObjectInZone(values, "America/New_York").toISO())
			.toBe("2026-03-08T03:30:00.000-04:00");
	});

	it("reports an unusable zone as an invalid DateTime rather than guessing", () => {
		const values = { year: 2026, month: 8, day: 12, hour: 9, minute: 0, second: 0 };

		expect(fromObjectInZone(values, "Not/AZone").isValid).toBe(false);
	});
});
