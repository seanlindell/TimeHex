import type { DateTime } from "luxon";

/**
 * The same half-open `[dayStart, nextDayStart)` day interval as
 * `singleDayTimeStamps`, for a day whose account timezone changed part-way
 * through: the day opens in `firstTimezone` and closes in `secondTimezone`.
 *
 * The upper bound is the next day's first instant in the closing zone and is
 * exclusive — see `singleDayTimeStamps` for why the old `endOf("day")` bound
 * dropped entries ending at 23:59:59.
 */
export default function (date: DateTime, firstTimezone: string, secondTimezone: string) {
  const start = date.setZone(firstTimezone, { keepLocalTime: true }).startOf("day");
  const end = date.setZone(secondTimezone, { keepLocalTime: true }).startOf("day").plus({ days: 1 });

  return {
    dayStart: Math.floor(start.toSeconds()),
    nextDayStart: Math.floor(end.toSeconds()),
  };
}
