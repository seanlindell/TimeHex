import { DateTime } from 'luxon';

export default function (date: Date, timezone: string) {
  const dt = DateTime.fromJSDate(date, { zone: timezone });
  const start = dt.startOf('day').toSeconds();
  const end = dt.endOf('day').toSeconds();

  return {
    dayStart: start,
    dayEnd: end,
  };
}