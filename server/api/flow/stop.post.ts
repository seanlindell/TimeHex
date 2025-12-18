import { db } from "#shared/db/index";
import { timeEntries, timeFlows } from "#shared/db/schema";
import { eq } from "drizzle-orm/expressions";
import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);

	const currentFlow = await db
		.select()
		.from(timeFlows)
		.where(eq(timeFlows.user_id, user.id));

	if (currentFlow.length === 0) {
		return {
			statusCode: 404,
			body: JSON.stringify({ message: "No flows found" }),
		};
	}

	await db.insert(timeEntries).values({
		user_id: user.id,
		time_bucket_id: currentFlow[0].time_bucket_id,
		description: currentFlow[0].description,
		start_time: currentFlow[0].start_time,
		end_time: Math.floor(Date.now() / 1000),
	});

	await db.delete(timeFlows).where(eq(timeFlows.user_id, user.id));

	return {
		statusCode: 200,
		body: JSON.stringify({ message: `Stop flow success` }),
	};
});
