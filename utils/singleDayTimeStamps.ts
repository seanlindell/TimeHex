import { useDayjs } from '#dayjs'

export default function (date: Date, timezone: string) {
  const dayjs = useDayjs();
  dayjs.extend(require('dayjs/plugin/timezone'));

  const dayStart = dayjs(date).tz(timezone).startOf('day');
  const dayEnd = dayjs(date).tz(timezone).endOf('day');

  return {
    dayStart: dayStart.unix(),
    dayEndnd: dayEnd.unix(),
  };
}