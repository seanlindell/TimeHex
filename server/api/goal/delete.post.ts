import { timeGoals, timeGoalPeriods } from "#shared/db/schema";
import { db } from "#shared/db/index";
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
			body: JSON.stringify({ message: "Goal not found" }),
		};
	}

	// await db
	// 	.update(timeGoals)
	// 	.set({
	// 		deleted: true
	// 	})
	// 	.where(eq(timeGoals.id, id));

  // TODO: Set the goal period end time to current timestamp

	await db.update(timeGoalPeriods).set({end_time: Math.floor(Date.now() / 1000)}).where(eq(timeGoalPeriods.time_goal_id, id));

	return {
		statusCode: 200,
		body: JSON.stringify({ message: "Goal updated" }),
	};
});
