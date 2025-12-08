import { DateTime } from "luxon";
import authorizeRequest from "~/utils/authorizeRequest";
import getBucketTotals from "~/utils/server/getBucketTotals";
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

  const startTime = DateTime.fromISO(start, { zone: startTimezones.startTimeZoneName }).startOf("day");
  const endTime = DateTime.fromISO(end, { zone: endTimezones.endTimeZoneName }).endOf("day");

  if (!startTime.isValid || !endTime.isValid) {
    return {
      statusCode: 400,
      body: JSON.stringify({ message: "Invalid timestamp" }),
    };
  }
  
  return getBucketTotals(event, Math.round(startTime.toSeconds()), Math.round(endTime.toSeconds()));
})
