import { describe, it, expect } from "vitest";
import { DateTime } from "luxon";
import singleDayTimeStamps from "~~/app/utils/singleDayTimeStamps";
import getMultiTimezoneDayTimeStamps from "~~/app/utils/getMultiTimezoneDayTimeStamps";

/**
 * The day boundaries every report is built from.
 *
 * The interval is half-open — `[dayStart, nextDayStart)` — because the entry
 * queries compare with a strict `<` on the upper bound. An `endOf("day")` bound
 * is 23:59:59.999, and flooring it to match the integer columns gave 23:59:59,
 * so an entry ending exactly then fell outside its own day.
 */
describe("singleDayTimeStamps", () => {
	const ZONE = "America/New_York";

	it("returns whole seconds, with the upper bound one day after the lower", () => {
		const { dayStart, nextDayStart } = singleDayTimeStamps(
			DateTime.fromISO("2026-06-10T13:45:12", { zone: ZONE }),
			ZONE,
		);

		expect(Number.isInteger(dayStart)).toBe(true);
		expect(Number.isInteger(nextDayStart)).toBe(true);
		expect(nextDayStart - dayStart).toBe(86_400);
	});

	it("puts the last second before midnight inside the day", () => {
		const { dayStart, nextDayStart } = singleDayTimeStamps(
			DateTime.fromISO("2026-06-10T13:45:12", { zone: ZONE }),
			ZONE,
		);

		const lastSecond = nextDayStart - 1;

		expect(lastSecond).toBeGreaterThanOrEqual(dayStart);
		expect(lastSecond).toBeLessThan(nextDayStart);
		expect(DateTime.fromSeconds(lastSecond, { zone: ZONE }).toFormat("HH:mm:ss")).toBe("23:59:59");
	});

	it("uses the account timezone, not the server's", () => {
		const london = singleDayTimeStamps(DateTime.fromISO("2026-06-10T12:00:00Z"), "Europe/London");
		const newYork = singleDayTimeStamps(DateTime.fromISO("2026-06-10T12:00:00Z"), ZONE);

		expect(london.dayStart).not.toBe(newYork.dayStart);
		expect(DateTime.fromSeconds(london.dayStart, { zone: "Europe/London" }).hour).toBe(0);
		expect(DateTime.fromSeconds(newYork.dayStart, { zone: ZONE }).hour).toBe(0);
	});

	// A day is not always 86,400 seconds long, and the bound has to follow the
	// clock rather than the arithmetic: on these two days a fixed day's worth of
	// seconds would land an hour either side of midnight.
	it("spans 23 hours on the short DST day", () => {
		// 2026-03-08: America/New_York springs forward at 02:00.
		const { dayStart, nextDayStart } = singleDayTimeStamps(
			DateTime.fromISO("2026-03-08T12:00:00", { zone: ZONE }),
			ZONE,
		);

		expect(nextDayStart - dayStart).toBe(23 * 3_600);
		expect(DateTime.fromSeconds(nextDayStart, { zone: ZONE }).hour).toBe(0);
	});

	it("spans 25 hours on the long DST day", () => {
		// 2026-11-01: America/New_York falls back at 02:00.
		const { dayStart, nextDayStart } = singleDayTimeStamps(
			DateTime.fromISO("2026-11-01T12:00:00", { zone: ZONE }),
			ZONE,
		);

		expect(nextDayStart - dayStart).toBe(25 * 3_600);
		expect(DateTime.fromSeconds(nextDayStart, { zone: ZONE }).hour).toBe(0);
	});

	it("tiles: one day's upper bound is the next day's lower bound", () => {
		const first = singleDayTimeStamps(DateTime.fromISO("2026-03-08T12:00:00", { zone: ZONE }), ZONE);
		const second = singleDayTimeStamps(DateTime.fromISO("2026-03-09T12:00:00", { zone: ZONE }), ZONE);

		expect(second.dayStart).toBe(first.nextDayStart);
	});
});

describe("getMultiTimezoneDayTimeStamps", () => {
	it("opens the day in one zone and closes it in the other", () => {
		const { dayStart, nextDayStart } = getMultiTimezoneDayTimeStamps(
			DateTime.fromISO("2026-06-10T00:00:00", { zone: "utc" }),
			"Europe/London",
			"America/New_York",
		);

		expect(DateTime.fromSeconds(dayStart, { zone: "Europe/London" }).hour).toBe(0);
		// The closing zone is five hours behind, so the day runs long rather
		// than ending before it began.
		expect(DateTime.fromSeconds(nextDayStart, { zone: "America/New_York" }).hour).toBe(0);
		expect(nextDayStart).toBeGreaterThan(dayStart);
	});
});
