import { timeGoals, timeGoalBuckets, timeGoalRanges, timeGoalPeriods } from "#shared/db/schema";
import { db } from "#shared/db/index";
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

	const goalBucketObjects = buckets.map((bucket: number) => {
		return {
			time_goal_id: results[0]!.id,
			time_bucket_id: bucket,
		};
	});

	if (goalBucketObjects.length > 0) {
		await db.insert(timeGoalBuckets).values(goalBucketObjects);
	}


	const goalRangeObjects = goalRanges.map(
		(range: typeof timeGoalRanges.$inferSelect) => {
			return {
				time_goal_id: results[0]!.id,
				minimum: range.minimum,
				maximum: range.maximum,
				time_type: range.time_type,
			};
		},
	);

	if (goalRangeObjects.length > 0) {
		await db.insert(timeGoalRanges).values(goalRangeObjects);
	}

	await db
		.insert(timeGoalPeriods)
		.values({
			time_goal_id: results[0]!.id,
			user_id: user.id,
			start_time: Math.floor(Date.now() / 1000),
			end_time: null,
		});

	return {
		statusCode: 200,
		body: JSON.stringify({ message: "Goal created" }),
	};
});
