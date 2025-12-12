import { DateTime } from "luxon";
import { dayRecordType } from "~/types/dayRecord.interface";
import authorizeRequest from "~/utils/authorizeRequest";
import getDayRecords from "~/utils/server/getDayRecords";
import getTimezonesForDay from "~/utils/server/getTimezonesForDay";

export default defineEventHandler(async (event) => {

  await authorizeRequest(event);
  const query = getQuery(event);

  const start = query.startDate?.toString();
  const end = query.endDate?.toString();

  if (start == undefined || end == undefined) {
    return {
      statusCode: 400,
      body: JSON.stringify({ message: "Invalid timestamp" }),
    };
  }

  const startTimezones = await getTimezonesForDay(event, start);
  const endTimezones = await getTimezonesForDay(event, end);

  const startTime = DateTime.fromISO(start, { setZone: true, zone: startTimezones.startTimeZoneName });
  const endTime = DateTime.fromISO(end, { setZone: true, zone: endTimezones.endTimeZoneName });

  
  const dayRecords: dayRecordType[] = [];
  
  let current = startTime;
  while (current <= endTime) {
    dayRecords.push(await getDayRecords(event, current));
    current = current.plus({ days: 1 });
  }

  return dayRecords;
})
