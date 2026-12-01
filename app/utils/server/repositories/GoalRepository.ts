import { eq, and, or, gt, lte, isNull, inArray } from "drizzle-orm";
import { getDb } from "~~/shared/db";
import { timeGoals, timeGoalBuckets, timeGoalRanges, timeGoalPeriods, timeBuckets } from "~~/shared/db/schema";
import type { IGoalRepository, GoalWithBucket, GoalRangeInput } from "./interfaces/IGoalRepository";
import type { Goal } from "~~/shared/types/repository/Goal";
import type { GoalPeriod } from "~~/shared/types/repository/GoalPeriod";
import type { GoalRange } from "~~/shared/types/repository/GoalRange";
import type { fullTimeGoalType } from "~~/shared/types/fullTimeGoal.interface";
import type { GoalVersionPeriod } from "~~/shared/types/repository/GoalVersionPeriod";

export class GoalRepository implements IGoalRepository {

    async createGoal(goal: Omit<Goal, "id" | "hash">): Promise<number> {
        const inserted = await getDb()
            .insert(timeGoals)
            .values(goal)
            .returning({ id: timeGoals.id });

        return inserted[0]!.id;
    }

    async getGoalByIdUnscoped(goalId: number): Promise<Goal | null> {
        const goals = await getDb()
            .select()
            .from(timeGoals)
            .where(eq(timeGoals.id, goalId));

        return goals.length > 0 ? goals[0]! : null;
    }

    async getGoalsWithActivePeriod(userId: number): Promise<Goal[]> {
        const rows = await getDb()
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
        return await getDb()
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

        await getDb()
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

        await getDb()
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
        await getDb()
            .insert(timeGoalPeriods)
            .values(period);

        return true;
    }

    async endGoalPeriods(goalId: number, endTime: number): Promise<number> {
        // Only open periods are closed: a period that already ended keeps its
        // original end time, so re-ending a superseded goal version can never
        // widen the window `getActiveGoalIdsAt` uses to report past days.
        //
        // The row count is what makes this a claim rather than a read: two
        // concurrent edits of the same goal serialize on the period row, and the
        // one that arrives second matches nothing.
        const closed = await getDb()
            .update(timeGoalPeriods)
            .set({ end_time: endTime })
            .where(
                and(
                    eq(timeGoalPeriods.time_goal_id, goalId),
                    isNull(timeGoalPeriods.end_time),
                ),
            )
            .returning({ id: timeGoalPeriods.id });

        return closed.length;
    }

    async getGoalRangesByGoalId(goalId: number): Promise<GoalRange[]> {
        return await getDb()
            .select()
            .from(timeGoalRanges)
            .where(eq(timeGoalRanges.time_goal_id, goalId));
    }

    async getActiveGoalIds(userId: number): Promise<number[]> {
        const rows = await getDb()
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
        const rows = await getDb()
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

    async getGoalVersionPeriodsByUserId(userId: number): Promise<GoalVersionPeriod[]> {
        return await getDb()
            .select({
                time_goal_id: timeGoalPeriods.time_goal_id,
                start_time: timeGoalPeriods.start_time,
                end_time: timeGoalPeriods.end_time,
                code: timeGoals.code,
            })
            .from(timeGoalPeriods)
            .innerJoin(timeGoals, eq(timeGoals.id, timeGoalPeriods.time_goal_id))
            .where(eq(timeGoals.user_id, userId));
    }

    async deleteGoalRangesByUserId(userId: number): Promise<boolean> {
        await getDb()
            .delete(timeGoalRanges)
            .where(
                inArray(
                    timeGoalRanges.time_goal_id,
                    getDb()
                        .select({ id: timeGoals.id })
                        .from(timeGoals)
                        .where(eq(timeGoals.user_id, userId)),
                ),
            );

        return true;
    }

    async deleteGoalBucketsByBucketId(bucketId: number): Promise<boolean> {
        await getDb()
            .delete(timeGoalBuckets)
            .where(eq(timeGoalBuckets.time_bucket_id, bucketId));

        return true;
    }

    async deleteGoalBucketsByUserId(userId: number): Promise<boolean> {
        await getDb()
            .delete(timeGoalBuckets)
            .where(
                inArray(
                    timeGoalBuckets.time_goal_id,
                    getDb()
                        .select({ id: timeGoals.id })
                        .from(timeGoals)
                        .where(eq(timeGoals.user_id, userId)),
                ),
            );

        return true;
    }

    async deleteGoalPeriodsByUserId(userId: number): Promise<boolean> {
        await getDb()
            .delete(timeGoalPeriods)
            .where(eq(timeGoalPeriods.user_id, userId));

        return true;
    }

    async deleteGoalsByUserId(userId: number): Promise<boolean> {
        await getDb()
            .delete(timeGoals)
            .where(eq(timeGoals.user_id, userId));

        return true;
    }

    async getGoalsWithRelationsByIds(goalIds: number[]): Promise<fullTimeGoalType[]> {
        return await getDb().query.timeGoals.findMany({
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
