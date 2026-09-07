import { DateTime } from "luxon";
import authorizeRequest from "~/utils/authorizeRequest";
import type { HourlyHeatmapView } from "~~/shared/types/view/HourlyHeatmapView";
import isIsoDate from "~~/shared/utils/isIsoDate";

const emptyHeatmap: HourlyHeatmapView = {
  Buckets: [],
  Weekly: Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => null)),
  Combined: Array.from({ length: 24 }, () => null),
};

export default defineEventHandler(async (event): Promise<HourlyHeatmapView> => {
  const user = await authorizeRequest(event);
  const query = getQuery(event);

  const start = query.startDate?.toString();
  const end = query.endDate?.toString();

  if (!isIsoDate(start) || !isIsoDate(end)) {
    return emptyHeatmap;
  }

  const timezoneService = event.context.container.resolve("timezoneService");
  const { StartTimeZoneName: zone } = await timezoneService.getTimezonesForDay(user.id, start);

  const startTime = DateTime.fromISO(start, { zone }).startOf("day");
  const endTime = DateTime.fromISO(end, { zone }).endOf("day");

  if (!startTime.isValid || !endTime.isValid) {
    return emptyHeatmap;
  }

  const entryService = event.context.container.resolve("entryService");

  return await entryService.getHourlyBucketHeatmap(
    user.id,
    Math.round(startTime.toSeconds()),
    Math.round(endTime.toSeconds()),
    zone,
  );
});
