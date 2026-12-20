import authorizeRequest from "~/utils/authorizeRequest";
import { parseIsoDateParam } from "~~/shared/utils/inputValidation";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	const date = parseIsoDateParam(getQuery(event).date);
	if (date == null) {
		throw createError({ statusCode: 400, statusMessage: "date must be in YYYY-MM-DD format" });
	}

	const timezoneService = resolve(event, "timezoneService");
	return await timezoneService.getDayBounds(user.id, date);
});
