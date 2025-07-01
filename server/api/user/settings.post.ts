import { db } from "~/db/index";
import { settings } from "~/db/schema";
import { eq } from "drizzle-orm";
import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);

	const { timeZoneId, entryFillType, percentage_calculation_type } = await readBody(event);

	await db
		.update(settings)
		.set({
			timezone_id: timeZoneId,
			entry_fill_type: entryFillType,
			goal_percentage_calculation_type: percentage_calculation_type
		})
		.where(eq(settings.user_id, user.id));

	return {
		statusCode: 200,
		body: JSON.stringify({ message: "Settings updated" }),
	};
});
