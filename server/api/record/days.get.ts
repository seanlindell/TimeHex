import { DateTime } from "luxon";
import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {

  const user = await authorizeRequest(event);
  const query = getQuery(event);

  const start = query.startDate?.toString();
  const end = query.endDate?.toString();

  if (start == undefined || end == undefined) {
    return [];
  }

  const timezoneService = event.context.container.resolve("timezoneService");

  const startTimezones = await timezoneService.getTimezonesForDay(user.id, start);
  const endTimezones = await timezoneService.getTimezonesForDay(user.id, end);

  const startTime = DateTime.fromISO(start, { setZone: true, zone: startTimezones.StartTimeZoneName });
  const endTime = DateTime.fromISO(end, { setZone: true, zone: endTimezones.EndTimeZoneName });

  const dayRecordService = event.context.container.resolve("dayRecordService");

  const dayRecords: dayRecordType[] = [];

  let current = startTime;
  while (current <= endTime) {
    dayRecords.push(await dayRecordService.getDayRecord(user.id, current));
    current = current.plus({ days: 1 });
  }

  return dayRecords;
});
