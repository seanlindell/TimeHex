import type { DateTime } from "luxon";

/**
 * The day containing `date` as a half-open interval `[dayStart, nextDayStart)`
 * in `timezone`, in whole seconds.
 *
 * The upper bound is the *next* day's first instant and is exclusive, which is
 * what every caller wants: entry timestamps are whole seconds and the queries
 * compare with a strict `<`, so a bound of `endOf("day")` (23:59:59.999,
 * floored to 23:59:59) silently dropped an entry ending exactly at 23:59:59
 * from its own day. Midnight belongs to the day it starts, so an entry ending
 * exactly at `dayStart` is the previous day's and one starting there is this
 * day's.
 */
export default function (date: DateTime, timezone: string) {
	const dt = date.setZone(timezone);
	const start = dt.startOf("day");

	return {
		dayStart: Math.floor(start.toSeconds()),
		nextDayStart: Math.floor(start.plus({ days: 1 }).toSeconds()),
	};
}
