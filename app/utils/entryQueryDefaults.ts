import type { DateTime } from "luxon";

export const DEFAULT_ENTRY_QUERY_MIN_DURATION = 0;
export const DEFAULT_ENTRY_QUERY_MAX_DURATION: number | null = null;

/**
 * Default range for `/entryquery`: the calendar month of `now` in `now`'s
 * timezone as `(startOfMonth, startOfNextMonth]`. Pairing this with the
 * query's `end_time > start AND end_time <= end` predicate covers every second
 * of the month — including entries ending at the final midnight — without
 * double-counting entries that ended at the previous month's closing midnight.
 */
export function defaultEntryQueryRange(now: DateTime): { startTime: number; endTime: number } {
	const monthStart = now.startOf("month");
	const nextMonthStart = monthStart.plus({ months: 1 }).startOf("month");
	return {
		startTime: Math.floor(monthStart.toSeconds()),
		endTime: Math.floor(nextMonthStart.toSeconds()),
	};
}
