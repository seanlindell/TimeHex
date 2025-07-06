import { timeGoals, timeGoalBuckets, timeGoalRanges } from "~/db/schema";
import { db } from "~/db/index";
import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	const { name, code, color, weight, favorite, buckets, goalRanges } =
		await readBody(event);

	const results = await db
		.insert(timeGoals)
		.values({
			user_id: user.id,
			name: name,
			code: code,
			color: color,
			weight: weight,
			favorite: favorite,
		})
		.returning({ id: timeGoals.id });

	let goalBucketObjects = buckets.map((bucket: number) => {
		return {
			time_goal_id: results[0].id,
			time_bucket_id: bucket,
		};
	});

	await db.insert(timeGoalBuckets).values(goalBucketObjects);

	let goalRangeObjects = goalRanges.map(
		(range: typeof timeGoalRanges.$inferSelect) => {
			return {
				time_goal_id: results[0].id,
				minimum: range.minimum,
				maximum: range.maximum,
				time_type: range.time_type,
			};
		},
	);

	await db.insert(timeGoalRanges).values(goalRangeObjects);

	return {
		statusCode: 200,
		body: JSON.stringify({ message: "Goal created" }),
	};
});
