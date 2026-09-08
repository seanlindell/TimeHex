import { DateTime } from "luxon";
import authorizeRequest from "~/utils/authorizeRequest";
import isIsoDate from "~~/shared/utils/isIsoDate";

export default defineEventHandler(async (event) => {
  const user = await authorizeRequest(event);
  const query = getQuery(event);

  const start = query.startDate?.toString();
  const end = query.endDate?.toString();

  if (!isIsoDate(start) || !isIsoDate(end)) {
    return [];
  }

  const timezoneService = event.context.container.resolve("timezoneService");

  const startTimezones = await timezoneService.getTimezonesForDay(user.id, start);
  const endTimezones = await timezoneService.getTimezonesForDay(user.id, end);

  const startTime = DateTime.fromISO(start, { zone: startTimezones.StartTimeZoneName }).startOf("day");
  // Exclusive upper bound: the first instant after the last requested day,
  // matching the half-open `[start, end)` convention the entry reads use.
  const endTime = DateTime.fromISO(end, { zone: endTimezones.EndTimeZoneName }).startOf("day").plus({ days: 1 });

  if (!startTime.isValid || !endTime.isValid) {
    return [];
  }

  const bucketService = event.context.container.resolve("bucketService");

  return await bucketService.getBucketTotals(user.id, Math.round(startTime.toSeconds()), Math.round(endTime.toSeconds()));
});
