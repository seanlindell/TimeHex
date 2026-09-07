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

  const dayRecordService = event.context.container.resolve("dayRecordService");

  return await dayRecordService.getDayRecordsForRange(user.id, start, end);
});
