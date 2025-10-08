import { DateTime } from "luxon";

export default function (date: DateTime, firstTimezone: string, secondTimezone: string) {
  const startDt = date.setZone(firstTimezone);
  const start = startDt.startOf("day").toSeconds();
  const endDt = date.setZone(secondTimezone);
  const end = endDt.endOf("day").toSeconds();

  return {
    dayStart: start,
    dayEnd: end,
  };
}
