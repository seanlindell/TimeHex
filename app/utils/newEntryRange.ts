import { DateTime } from "luxon";

const HOUR = 3600;

/**
 * The calendar day a `?date=yyyy-MM-dd` names, or null when it names none.
 * Read in UTC, which skips no dates: in the device's zone a date that zone
 * skipped (Samoa's 2011-12-30) would turn into the next one. The caller
 * places the day in the account's zone.
 */
export function requestedDay(value: unknown): { year: number; month: number; day: number; iso: string } | null {
	if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;

	const date = DateTime.fromISO(value, { zone: "utc" });
	if (!date.isValid) return null;

	return { year: date.year, month: date.month, day: date.day, iso: value };
}

/** What `newEntryRange` needs to know about the day, all in epoch seconds. */
export interface NewEntryDay {
	/** Midnight at the start of the day, in the account's zone. */
	dayStart: number;
	/** Midnight at the start of the next day. */
	dayEnd: number;
	/** 9:00 on the day: where a day with nothing on it starts. */
	morning: number;
	now: number;
	/** The latest end among the day's entries, or null when it has none. */
	lastEntryEnd: number | null;
	/** When the running timer started, or null (or absent) when none is running. */
	runningSince?: number | null;
}

/**
 * The start and end a new entry on a given day opens with, when the entry form
 * is reached from that day's page.
 *
 * A forgotten entry usually follows the last one, so it starts where the day's
 * last entry ended, and runs an hour. A day with nothing on it starts at 9:00,
 * except today, where the hour up to now is the likelier guess. Nothing is
 * placed past the end of the day, or after now on a day that has begun: the
 * end is pulled back to that point, and when that leaves no room after the
 * last entry, the range is the hour (or what there is of it) up to it instead.
 *
 * A timer that started during the day already covers the time from its start,
 * and becomes an entry when it stops, so that start is a limit too. One that
 * started at or before the day's midnight covers all of the day so far, which
 * leaves no free time to offer; it is left out, and the usual guess stands.
 */
export function newEntryRange(day: NewEntryDay): { startTime: number; endTime: number } {
	// Midnight itself is part of the day, so the day has begun from it on.
	const begun = day.now >= day.dayStart;
	const limit = begun ? Math.min(day.dayEnd, day.now) : day.dayEnd;
	const timerStart = day.runningSince != null && day.runningSince > day.dayStart && day.runningSince < limit
		? day.runningSince
		: null;
	const latest = Math.min(limit, timerStart ?? Infinity);

	const followsLastEntry = day.lastEntryEnd != null && day.lastEntryEnd >= day.dayStart && day.lastEntryEnd < latest;

	if (followsLastEntry) {
		return { startTime: day.lastEntryEnd!, endTime: Math.min(day.lastEntryEnd! + HOUR, latest) };
	}

	const isToday = begun && day.now < day.dayEnd;
	if (day.lastEntryEnd == null && !isToday && day.morning + HOUR <= latest) {
		return { startTime: day.morning, endTime: day.morning + HOUR };
	}

	return { startTime: Math.max(day.dayStart, latest - HOUR), endTime: latest };
}

/**
 * How long a start/end pair lasts, for the form to show as the times change:
 * "1 h 30 min", "45 min", "2 h 5 s". Null when the end is before the start,
 * which the form's validation reports in its own words.
 */
export function describeEntryLength(startTime: number, endTime: number): string | null {
	const length = Math.floor(endTime - startTime);
	if (!Number.isFinite(length) || length < 0) return null;

	const hours = Math.floor(length / HOUR);
	const minutes = Math.floor((length % HOUR) / 60);
	const seconds = length % 60;

	const parts = [
		hours > 0 ? `${hours} h` : null,
		minutes > 0 ? `${minutes} min` : null,
		seconds > 0 ? `${seconds} s` : null,
	].filter((part) => part != null);

	return parts.length > 0 ? parts.join(" ") : "0 min";
}
