import { timeGoals, timeGoalBuckets } from "~/db/schema";
import { db } from "~/db/index";
import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	const { name, code, color, favorite, buckets } = await readBody(event);

	const results = await db.insert(timeGoals).values({
		user_id: user.id,
		name: name,
		code: code,
		color: color,
    	favorite: favorite,
	}).returning({ id: timeGoals.id });

	let goalBucketObjects = buckets.map((bucket: number) => {
		return {
			time_goal_id: results[0].id,
			time_bucket_id: bucket
		};
	});

	await db.insert(timeGoalBuckets).values(goalBucketObjects);

	return {
		statusCode: 200,
		body: JSON.stringify({ message: "Goal created" }),
	};
});
