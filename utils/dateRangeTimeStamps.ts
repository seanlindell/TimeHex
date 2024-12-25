import { DateTime } from 'luxon';

export default function (startDate: Date, endDate: Date, timezone: string) {

  const startDateTime = DateTime.fromJSDate(startDate, { zone: timezone });
  const endDateTime = DateTime.fromJSDate(endDate, { zone: timezone });

  const start = startDateTime.startOf('day').toSeconds();
  const end = endDateTime.endOf('day').toSeconds();

  return {
    rangeStart: start,
    rangeEnd: end,
  };
}