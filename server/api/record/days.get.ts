import { DateTime } from "luxon";
import { dayRecordType } from "~/types/dayRecord.interface";
import authorizeRequest from "~/utils/authorizeRequest";
import getDayRecords from "~/utils/server/getDayRecords";

export default defineEventHandler(async (event) => {

  await authorizeRequest(event);
  const query = getQuery(event);

  const startDate = query.startDate;
  const endDate = query.endDate;

  if (startDate == undefined || endDate == undefined) {
    return {
      statusCode: 400,
      body: JSON.stringify({ message: "Invalid date" }),
    };
  }

  const start = DateTime.fromISO(startDate.toString());
  const end = DateTime.fromISO(endDate.toString());
  const dayRecords: dayRecordType[] = [];
  
  let current = start;
  while (current <= end) {
    dayRecords.push(await getDayRecords(event, current));
    console.log("Record for " + current.toISODate());
    current = current.plus({ days: 1 });
  }

  return dayRecords;
})
