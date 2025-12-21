import type { DateTime } from "luxon";

export default function (date: DateTime, firstTimezone: string, secondTimezone: string) {
  const startDt = date.setZone(firstTimezone, { keepLocalTime: true });
  const start = startDt.startOf("day").toSeconds();
  const endDt = date.setZone(secondTimezone, { keepLocalTime: true });
  const end = endDt.endOf("day").toSeconds();

  return {
    dayStart: start,
    dayEnd: end,
  };
}
