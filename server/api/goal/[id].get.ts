import { db } from "~/db/index";
import { timeBuckets, timeGoalBuckets, timeGoals } from "~/db/schema";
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
		
	const rows = await db
		.select({
			goal: timeGoals,
			buckets: timeBuckets
		})
		.from(timeGoals)
		.where(
			and(
				eq(timeGoals.id, Number(params?.id)),
				eq(timeGoals.user_id, user.id),
			),
		)
		.leftJoin(timeGoalBuckets, eq(timeGoals.id, timeGoalBuckets.time_goal_id))
		.leftJoin(timeBuckets, eq(timeGoalBuckets.time_bucket_id, timeBuckets.id));

	if (rows.length < 1) {
		return {
			statusCode: 401,
			body: JSON.stringify({
				message: "You are not authorized to edit this bucket",
			}),
		};
	}

	let buckets = [];

	for (let i = 0; i < rows.length; i++) {
		buckets.push({
			id: rows[i].buckets?.id,
			name: rows[i].buckets?.name,
			color: rows[i].buckets?.color,
			code: rows[i].buckets?.code,
		});
	}

	let goal = {
		id: rows[0].goal.id,
		name: rows[0].goal.name,
		code: rows[0].goal.code,
		color: rows[0].goal.color,
		user_id: rows[0].goal.user_id,
		favorite: rows[0].goal.favorite,
		buckets: buckets

	};
	
	return goal;
});
