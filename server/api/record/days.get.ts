import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {

  const user = await authorizeRequest(event);
  const query = getQuery(event);

  const start = query.startDate?.toString();
  const end = query.endDate?.toString();

  if (start == undefined || end == undefined) {
    return [];
  }

  const dayRecordService = event.context.container.resolve("dayRecordService");

  return await dayRecordService.getDayRecordsForRange(user.id, start, end);
});
