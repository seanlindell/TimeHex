import { db } from "~/db/index";
import { timeBuckets, timeGoals, timeGoalRanges } from "~/db/schema";
import { eq, and } from "drizzle-orm";
import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {
  const user = await authorizeRequest(event);
	const params = event.context.params;

  if (
		params != undefined &&
		params["id"] !== undefined &&
		!Number.isInteger(Number(params.id))
	) {
		throw createError({ statusCode: 400, message: "Invalid user ID" });
	}

  const timeGoal = await db
    .select(
      {
        user_id: timeGoals.user_id,
      }
    )
    .from(timeGoals)
    .where(eq(timeGoals.id, Number(params?.id)));

    if (timeGoal.length < 1 || timeGoal[0].user_id !== user.id) {
      return {
        statusCode: 401,
        body: JSON.stringify({
          message: "You are not authorized to edit this goal",
        }),
      };
    }
  
    const goalRanges = await db
      .select()
      .from(timeGoalRanges)
      .where(eq(timeGoalRanges.time_goal_id, Number(params?.id)));

  return goalRanges;
})
