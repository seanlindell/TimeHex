import { db } from "~/db/index";
import { timeBuckets, timeGoals } from "~/db/schema";
import { eq, and } from "drizzle-orm";
import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	const params = event.context.params;

	// Validate the ID as an integer
	if (
		params != undefined &&
		params["id"] !== undefined &&
		!Number.isInteger(Number(params.id))
	) {
		throw createError({ statusCode: 400, message: "Invalid user ID" });
	}

	const goal = await db
		.select()
		.from(timeGoals)
		.where(
			and(
				eq(timeGoals.id, Number(params?.id)),
				eq(timeGoals.user_id, user.id),
			),
		);

	if (goal.length < 1) {
		return {
			statusCode: 401,
			body: JSON.stringify({
				message: "You are not authorized to edit this bucket",
			}),
		};
	}

	return goal[0];
});
