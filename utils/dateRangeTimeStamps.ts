import { useDayjs } from '#dayjs'

export default function (startDate: Date, endDate: Date, timezone: string) {
  const dayjs = useDayjs();
  dayjs.extend(require('dayjs/plugin/timezone'));

  const rangeStart = dayjs(startDate).tz(timezone).startOf('day');
  const rangeEnd = dayjs(endDate).tz(timezone).endOf('day');

  return {
    rangeStart: rangeStart.unix(),
    rangeEnd: rangeEnd.unix(),
  };
}