import { DateTime } from 'luxon';

export default function (date: DateTime, timezone: string) {
  
  const dt = date.setZone(timezone);
  const start = dt.startOf('day').toSeconds();
  const end = dt.endOf('day').toSeconds();

  return {
    dayStart: start,
    dayEnd: end,
  };
}