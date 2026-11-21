import { DateTime } from "luxon";

/**
 * Whether `zone`'s calendar has the date `day` names (`day` is a calendar date,
 * built in UTC). A clock change skips an hour, never a date, even one at
 * midnight. A zone that moved across the date line skipped a whole date:
 * Pacific/Apia went from December 29, 2011 straight to December 31, and the
 * server reads its December 30 as the 31st.
 */
export function zoneHasDay(day: DateTime, zone: string): boolean {
	const local = DateTime.fromObject({ year: day.year, month: day.month, day: day.day }, { zone });
	// A zone name Luxon doesn't know gives no grounds to skip anything.
	return !local.isValid || local.toISODate() === day.toISODate();
}

/**
 * `day`, or, when `zone` skipped it, the next day in the direction of `step`.
 * No zone has skipped two dates in a row, so one more step always lands on a
 * day it has. An unknown zone (`null`) changes nothing.
 */
export default function nearestDayInZone(day: DateTime, step: 1 | -1, zone: string | null): DateTime {
	if (zone == null || zoneHasDay(day, zone)) return day;
	return day.plus({ days: step });
}
