import { H3Event } from "h3";
import { db } from "#shared/db";
import { timeGoalPeriods, timeGoals } from "#shared/db/schema";
import { eq, and, or, gt, lt, gte, isNull, lte, inArray } from "drizzle-orm";
import authorizeRequest from "../authorizeRequest";
import type { fullTimeGoalType } from "~/types/fullTimeGoal.interface";


export default async function (
	event: H3Event,
	timestamp: number | undefined = undefined,
): Promise<fullTimeGoalType[]> {

  const user = await authorizeRequest(event);

  let goalIds : { id: number }[] = Array(0);


  if (timestamp == null) {
    goalIds = await db
    .selectDistinct({ id: timeGoals.id })
    .from(timeGoals)
    .innerJoin(timeGoalPeriods, eq(timeGoals.id, timeGoalPeriods.time_goal_id))
    .where(
      and(
        eq(timeGoals.user_id, user.id),
        isNull(timeGoalPeriods.end_time)
      )
    );
  }
  else {
    goalIds = await db
    .selectDistinct({ id: timeGoals.id })
    .from(timeGoals)
    .innerJoin(timeGoalPeriods, eq(timeGoals.id, timeGoalPeriods.time_goal_id))
    .where(
      and(
        eq(timeGoals.user_id, user.id),
        and(
          lte(timeGoalPeriods.start_time, timestamp),
          or(
            isNull(timeGoalPeriods.end_time),
            gt(timeGoalPeriods.end_time, timestamp)
          )
        )
      )
    );
  }
  
  const idMapping = goalIds.map(g => g.id)
  
  // Then use the Queries API with those IDs
  const timeGoalData = await db.query.timeGoals.findMany({
    where: inArray(timeGoals.id, idMapping),
    with: {
      timeGoalRanges: true,
      timeGoalBuckets: {
        with: {
          timeBucket: true,
        },
      },
      timeGoalPeriods: true
    },
  });


  return timeGoalData;
}
