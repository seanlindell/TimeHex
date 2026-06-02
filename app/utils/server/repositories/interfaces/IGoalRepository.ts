import type { Bucket } from "~~/shared/types/repository/Bucket";
import type { Goal } from "~~/shared/types/repository/Goal";
import type { GoalPeriod } from "~~/shared/types/repository/GoalPeriod";
import type { GoalRange } from "~~/shared/types/repository/GoalRange";

/** A goal row joined with one of its (nullable) buckets. */
export type GoalWithBucket = {
    goal: Goal;
    bucket: Bucket | null;
};

/** The values needed to create a goal range (the goal id is supplied separately). */
export type GoalRangeInput = Omit<GoalRange, "id" | "time_goal_id">;

export interface IGoalRepository {

    createGoal(goal: Omit<Goal, "id" | "hash">): Promise<number>;

    getGoalByIdUnscoped(goalId: number): Promise<Goal | null>;

    getGoalsWithActivePeriod(userId: number): Promise<Goal[]>;

    getGoalWithBucketsById(goalId: number, userId: number): Promise<GoalWithBucket[]>;

    createGoalBuckets(goalId: number, bucketIds: number[]): Promise<boolean>;

    createGoalRanges(goalId: number, ranges: GoalRangeInput[]): Promise<boolean>;

    createGoalPeriod(period: Omit<GoalPeriod, "id">): Promise<boolean>;

    endGoalPeriods(goalId: number, endTime: number): Promise<boolean>;

    getGoalRangesByGoalId(goalId: number): Promise<GoalRange[]>;
}
