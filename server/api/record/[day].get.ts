import { DateTime } from "luxon";
import authorizeRequest from "~/utils/authorizeRequest";
import getDayRecords from "~/utils/server/getDayRecords";

export default defineEventHandler(async (event) => {

  await authorizeRequest(event);
  const params = event.context?.params;

  if (params == undefined || params["day"] == undefined) {
		return {
			statusCode: 400,
			body: JSON.stringify({ message: "Invalid day" }),
		};
	}

  const day = DateTime.fromISO(params.day);

  if (day.isValid == false) {
    return {
      statusCode: 400,
      body: JSON.stringify({ message: "Invalid day" }),
    };
  }

  const dayRecord = await getDayRecords(event, day);

  return dayRecord;
})
