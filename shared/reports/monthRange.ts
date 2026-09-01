import { DateTime } from "luxon";

/**
 * Month math for the month report and dashboard bucket-totals widgets.
 *
 * The server defines a "day"/"month" in the account's timezone, so any current
 * day/month read has to happen in that zone. Following `shared/widgets/dateRange.ts`,
 * these helpers stay pure and take `now` (already resolved into the account zone
 * by `useAccountTimezone().now()`) as a parameter, so they are testable in the
 * node test environment and the components merely feed them the right `now`.
 *
 * A month's ISO start/end dates are date-only, so they are the same in every
 * zone; only the "what is now / current day / current month" reads depend on it.
 */

export type MonthRange = { startDate: string; endDate: string };

/**
 * The inclusive ISO date range (`YYYY-MM-DD`) covering a calendar month. Date
 * only, so zone-independent.
 */
export function monthRange(year: number, month: number): MonthRange {
	const start = DateTime.fromObject({ year, month, day: 1 });
	return {
		startDate: start.toISODate() ?? "",
		endDate: start.endOf("month").toISODate() ?? "",
	};
}

/**
 * The `{ year, month }` that is `monthsAgo` months before `now` (0 = the month
 * of `now`). `now` must already be in the account zone.
 */
export function monthFromNow(now: DateTime, monthsAgo = 0): { year: number; month: number } {
	const target = now.minus({ months: monthsAgo });
	return { year: target.year, month: target.month };
}

/**
 * Days elapsed in a month, for averaging: the full month length for a past or
 * future month, but the current day-of-month when `now` falls inside it (so an
 * in-progress month averages over the days seen so far). `now` must already be
 * in the account zone.
 */
export function elapsedDaysInMonth(year: number, month: number, now: DateTime): number {
	if (now.year === year && now.month === month) return now.day;
	return DateTime.fromObject({ year, month, day: 1 }).daysInMonth ?? 30;
}
