import { db } from "#shared/db/index";
import { timeGoalPeriods, timeGoals } from "#shared/db/schema";
import { eq, and, isNull } from "drizzle-orm";
import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);

	const goals = await db
		.select({
			id: timeGoals.id,
			name: timeGoals.name,
			code: timeGoals.code,
			color: timeGoals.color,
			weight: timeGoals.weight,
			favorite: timeGoals.favorite
		})
		.from(timeGoals)
		.where(and(eq(timeGoals.user_id, user.id), isNull(timeGoalPeriods.end_time)))
		.leftJoin(timeGoalPeriods, eq(timeGoals.id, timeGoalPeriods.time_goal_id));

	return goals; // TODO: Convertt weight to number
});
