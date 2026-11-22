const HOUR = 3600;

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
 * placed after now or past the end of the day: the end is pulled back to the
 * earlier of the two, and when that leaves no room after the last entry, the
 * range is the hour (or what there is of it) up to that point instead.
 *
 * A timer that started during the day already covers the time from its start,
 * and becomes an entry when it stops, so that start is a limit too. One that
 * started before the day covers all of it, and is left out.
 */
export function newEntryRange(day: NewEntryDay): { startTime: number; endTime: number } {
	const timerStart = day.runningSince != null && day.runningSince > day.dayStart && day.runningSince < Math.min(day.dayEnd, day.now)
		? day.runningSince
		: null;
	const latest = Math.min(day.dayEnd, day.now, timerStart ?? Infinity);

	// A day that has not started yet: nothing to clamp against.
	if (latest <= day.dayStart) {
		return { startTime: day.morning, endTime: day.morning + HOUR };
	}

	const isToday = day.now < day.dayEnd;
	const followsLastEntry = day.lastEntryEnd != null && day.lastEntryEnd >= day.dayStart && day.lastEntryEnd < latest;

	if (followsLastEntry) {
		return { startTime: day.lastEntryEnd!, endTime: Math.min(day.lastEntryEnd! + HOUR, latest) };
	}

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
