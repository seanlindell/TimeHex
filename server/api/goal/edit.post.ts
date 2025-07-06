import { timeGoals, timeGoalBuckets, timeGoalRanges } from "~/db/schema";
import { db } from "~/db/index";
import { eq, and } from "drizzle-orm";
import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	const { id, name, code, color, weight, favorite, buckets, goalRanges } =
		await readBody(event);

	const goal = await db.select().from(timeGoals).where(eq(timeGoals.id, id));

	if (goal.length > 0 && goal[0].user_id !== user.id) {
		return {
			statusCode: 401,
			body: JSON.stringify({
				message: "You are not authorized to edit this goal",
			}),
		};
	}

	if (!goal) {
		return {
			statusCode: 404,
			body: JSON.stringify({ message: "Bucket not found" }),
		};
	}

	await db
		.update(timeGoals)
		.set({
			name: name,
			code: code,
			color: color,
			weight: weight,
			favorite: favorite,
		})
		.where(eq(timeGoals.id, id));

	await db.delete(timeGoalBuckets).where(eq(timeGoalBuckets.time_goal_id, id));

	let goalBucketObjects = buckets.map((bucket: number) => {
		return {
			time_goal_id: id,
			time_bucket_id: bucket,
		};
	});

	if (goalBucketObjects.length > 0) {
		await db.insert(timeGoalBuckets).values(goalBucketObjects);
	}

	await db.delete(timeGoalRanges).where(eq(timeGoalRanges.time_goal_id, id));

	let goalRangeObjects = goalRanges.map(
		(range: typeof timeGoalRanges.$inferSelect) => {
			return {
				time_goal_id: id,
				minimum: range.minimum,
				maximum: range.maximum,
				time_type: range.time_type,
			};
		},
	);

	if (goalRangeObjects.length > 0) {
		await db.insert(timeGoalRanges).values(goalRangeObjects);
	}

	return {
		statusCode: 200,
		body: JSON.stringify({ message: "Bucket updated" }),
	};
});
