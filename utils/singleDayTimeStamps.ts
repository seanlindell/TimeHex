import { useDayjs } from '#dayjs'

export default function (date: Date, timezone: string) {
  const dayjs = useDayjs();

  const dayStart = dayjs(date).tz(timezone).startOf('day');
  const dayEnd = dayjs(date).tz(timezone).endOf('day');

  return {
    dayStart: dayStart.unix(),
    dayEnd: dayEnd.unix(),
  };
}