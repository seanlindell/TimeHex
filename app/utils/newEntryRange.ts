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
	/** The day's entries, as its page lists them. */
	entries: ReadonlyArray<{ startTime: number; endTime: number }>;
	/** When the running timer started, or null (or absent) when none is running. */
	runningSince?: number | null;
	/**
	 * The latest end an entry may have (now plus `MAX_ENTRY_END_AHEAD_SECONDS`).
	 * It holds only on the day it falls in: a day wholly past it opens as any
	 * other future day, and the form then says why it cannot be saved.
	 */
	latestEnd?: number;
}

/**
 * The start and end a new entry on a given day opens with, when the entry form
 * is reached from that day's page.
 *
 * A forgotten entry usually follows the last one, so it starts where the day's
 * last entry ended, and runs an hour. A day with nothing on it starts at 9:00,
 * except today, where the hour up to now is the likelier guess. Nothing is
 * placed past the end of the day, after now on a day that has begun, or past
 * `latestEnd` on the day it falls in.
 *
 * A timer that started during the day already covers the time from its start,
 * and becomes an entry when it stops, so that start is a limit too. One that
 * started at or before the day's midnight covers all of the day so far, which
 * leaves no free time to offer; it is left out, and the usual guess stands.
 *
 * When there is no room after the last entry (it runs up to the limit, as
 * after a switch, when the timer starts where the last entry ended), the range
 * goes in the latest stretch before the limit that no entry covers: from the
 * entry it follows for an hour, or, before the day's first entry, the hour up
 * to it. Only a day logged all the way to the limit gets the hour up to the
 * limit, which then overlaps what is there, as there is nothing free to offer.
 */
export function newEntryRange(day: NewEntryDay): { startTime: number; endTime: number } {
	// Midnight itself is part of the day, so the day has begun from it on.
	const begun = day.now >= day.dayStart;
	const allowedEnd = day.latestEnd != null && day.latestEnd > day.dayStart ? day.latestEnd : Infinity;
	const limit = Math.min(begun ? Math.min(day.dayEnd, day.now) : day.dayEnd, allowedEnd);
	const timerStart = day.runningSince != null && day.runningSince > day.dayStart && day.runningSince < limit
		? day.runningSince
		: null;
	const latest = Math.min(limit, timerStart ?? Infinity);
	const hourUpToLatest = { startTime: Math.max(day.dayStart, latest - HOUR), endTime: latest };

	// An entry ending exactly at midnight is the previous day's, as on the server.
	const logged = day.entries.filter((entry) => entry.endTime > day.dayStart && entry.startTime < day.dayEnd);
	if (logged.length === 0) {
		const isToday = begun && day.now < day.dayEnd;
		return !isToday && day.morning >= day.dayStart && day.morning + HOUR <= latest
			? { startTime: day.morning, endTime: day.morning + HOUR }
			: hourUpToLatest;
	}

	const lastEntryEnd = Math.max(...logged.map((entry) => entry.endTime));
	if (lastEntryEnd < latest) {
		return { startTime: lastEntryEnd, endTime: Math.min(lastEntryEnd + HOUR, latest) };
	}

	const gap = latestGap(logged, day.dayStart, latest);
	if (gap == null) return hourUpToLatest;

	return gap.start > day.dayStart
		? { startTime: gap.start, endTime: Math.min(gap.start + HOUR, gap.end) }
		: { startTime: Math.max(gap.start, gap.end - HOUR), endTime: gap.end };
}

/** The last stretch of `[from, to)` that no entry covers, or null when they cover all of it. */
function latestGap(
	entries: ReadonlyArray<{ startTime: number; endTime: number }>,
	from: number,
	to: number,
): { start: number; end: number } | null {
	const inRange = entries
		.filter((entry) => entry.startTime < to && entry.endTime > from)
		.sort((a, b) => a.startTime - b.startTime);

	let gap: { start: number; end: number } | null = null;
	let coveredTo = from;
	for (const entry of inRange) {
		if (entry.startTime > coveredTo) gap = { start: coveredTo, end: entry.startTime };
		coveredTo = Math.max(coveredTo, entry.endTime);
	}
	if (coveredTo < to) gap = { start: coveredTo, end: to };

	return gap;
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
