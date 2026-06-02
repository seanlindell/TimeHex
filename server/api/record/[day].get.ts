import { DateTime } from "luxon";
import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {

  const user = await authorizeRequest(event);
  const params = event.context?.params;

  if (params == undefined || params["day"] == undefined) {
		return null;
	}

  const day = DateTime.fromISO(params.day);

  if (day.isValid == false) {
    return null;
  }

  const dayRecordService = event.context.container.resolve("dayRecordService");

  return await dayRecordService.getDayRecord(user.id, day);
});
