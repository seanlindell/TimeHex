import { eq, and, or, gt, lte, isNull, inArray } from "drizzle-orm";
import { db } from "~~/shared/db";
import { timeGoals, timeGoalBuckets, timeGoalRanges, timeGoalPeriods, timeBuckets } from "~~/shared/db/schema";
import type { IGoalRepository, GoalWithBucket, GoalRangeInput } from "./interfaces/IGoalRepository";
import type { Goal } from "~~/shared/types/repository/Goal";
import type { GoalPeriod } from "~~/shared/types/repository/GoalPeriod";
import type { GoalRange } from "~~/shared/types/repository/GoalRange";
import type { fullTimeGoalType } from "~~/shared/types/fullTimeGoal.interface";

export class GoalRepository implements IGoalRepository {

    async createGoal(goal: Omit<Goal, "id" | "hash">): Promise<number> {
        const inserted = await db
            .insert(timeGoals)
            .values(goal)
            .returning({ id: timeGoals.id });

        return inserted[0]!.id;
    }

    async getGoalByIdUnscoped(goalId: number): Promise<Goal | null> {
        const goals = await db
            .select()
            .from(timeGoals)
            .where(eq(timeGoals.id, goalId));

        return goals.length > 0 ? goals[0]! : null;
    }

    async getGoalsWithActivePeriod(userId: number): Promise<Goal[]> {
        const rows = await db
            .select()
            .from(timeGoals)
            .where(
                and(
                    eq(timeGoals.user_id, userId),
                    isNull(timeGoalPeriods.end_time),
                ),
            )
            .leftJoin(timeGoalPeriods, eq(timeGoals.id, timeGoalPeriods.time_goal_id));

        return rows.map((row) => row.time_goals);
    }

    async getGoalWithBucketsById(goalId: number, userId: number): Promise<GoalWithBucket[]> {
        return await db
            .select({
                goal: timeGoals,
                bucket: timeBuckets,
            })
            .from(timeGoals)
            .where(
                and(
                    eq(timeGoals.id, goalId),
                    eq(timeGoals.user_id, userId),
                ),
            )
            .leftJoin(timeGoalBuckets, eq(timeGoals.id, timeGoalBuckets.time_goal_id))
            .leftJoin(timeBuckets, eq(timeGoalBuckets.time_bucket_id, timeBuckets.id));
    }

    async createGoalBuckets(goalId: number, bucketIds: number[]): Promise<boolean> {
        if (bucketIds.length === 0) return true;

        await db
            .insert(timeGoalBuckets)
            .values(
                bucketIds.map((bucketId) => ({
                    time_goal_id: goalId,
                    time_bucket_id: bucketId,
                })),
            );

        return true;
    }

    async createGoalRanges(goalId: number, ranges: GoalRangeInput[]): Promise<boolean> {
        if (ranges.length === 0) return true;

        await db
            .insert(timeGoalRanges)
            .values(
                ranges.map((range) => ({
                    time_goal_id: goalId,
                    minimum: range.minimum,
                    maximum: range.maximum,
                    time_type: range.time_type,
                })),
            );

        return true;
    }

    async createGoalPeriod(period: Omit<GoalPeriod, "id">): Promise<boolean> {
        await db
            .insert(timeGoalPeriods)
            .values(period);

        return true;
    }

    async endGoalPeriods(goalId: number, endTime: number): Promise<boolean> {
        await db
            .update(timeGoalPeriods)
            .set({ end_time: endTime })
            .where(eq(timeGoalPeriods.time_goal_id, goalId));

        return true;
    }

    async getGoalRangesByGoalId(goalId: number): Promise<GoalRange[]> {
        return await db
            .select()
            .from(timeGoalRanges)
            .where(eq(timeGoalRanges.time_goal_id, goalId));
    }

    async getActiveGoalIds(userId: number): Promise<number[]> {
        const rows = await db
            .selectDistinct({ id: timeGoals.id })
            .from(timeGoals)
            .innerJoin(timeGoalPeriods, eq(timeGoals.id, timeGoalPeriods.time_goal_id))
            .where(
                and(
                    eq(timeGoals.user_id, userId),
                    isNull(timeGoalPeriods.end_time),
                ),
            );

        return rows.map((row) => row.id);
    }

    async getActiveGoalIdsAt(userId: number, timestamp: number): Promise<number[]> {
        const rows = await db
            .selectDistinct({ id: timeGoals.id })
            .from(timeGoals)
            .innerJoin(timeGoalPeriods, eq(timeGoals.id, timeGoalPeriods.time_goal_id))
            .where(
                and(
                    eq(timeGoals.user_id, userId),
                    lte(timeGoalPeriods.start_time, timestamp),
                    or(
                        isNull(timeGoalPeriods.end_time),
                        gt(timeGoalPeriods.end_time, timestamp),
                    ),
                ),
            );

        return rows.map((row) => row.id);
    }

    async getGoalsWithRelationsByIds(goalIds: number[]): Promise<fullTimeGoalType[]> {
        return await db.query.timeGoals.findMany({
            where: inArray(timeGoals.id, goalIds),
            with: {
                timeGoalRanges: true,
                timeGoalBuckets: {
                    with: {
                        timeBucket: true,
                    },
                },
                timeGoalPeriods: true,
            },
        });
    }
}
