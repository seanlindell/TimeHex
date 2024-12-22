import { db } from "~/db/index";
import { settings } from "~/db/schema";
import { eq } from "drizzle-orm";
import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {
  console.log("POST");
	const user = await authorizeRequest(event);

	const { timeZoneId } = await readBody(event);

	await db.update(settings)
		.set({
			timezone_id: timeZoneId,
		})
		.where(eq(settings.user_id, user.id));

	return {
		statusCode: 200,
		body: JSON.stringify({ message: "Settings updated" }),
	};
});
