import type { Bucket } from "~~/shared/types/repository/Bucket";
import type { Goal } from "~~/shared/types/repository/Goal";
import type { GoalPeriod } from "~~/shared/types/repository/GoalPeriod";
import type { GoalRange } from "~~/shared/types/repository/GoalRange";
import type { fullTimeGoalType } from "~~/shared/types/fullTimeGoal.interface";
import type { GoalVersionPeriod } from "~~/shared/types/repository/GoalVersionPeriod";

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

    /**
     * Closes the goal's currently-open period(s) at `endTime` and returns how many
     * it closed. Periods that have already ended are left alone, so their
     * historical bounds never move; a count of 0 means the goal was not live —
     * either it was already ended or a concurrent write got there first.
     */
    endGoalPeriods(goalId: number, endTime: number): Promise<number>;

    getGoalRangesByGoalId(goalId: number): Promise<GoalRange[]>;

    /** Ids of the user's goals that have a currently-active period (null end time). */
    getActiveGoalIds(userId: number): Promise<number[]>;

    /** Ids of the user's goals whose period contains `timestamp`. */
    getActiveGoalIdsAt(userId: number, timestamp: number): Promise<number[]>;

    /** Every goal period the user has, open and closed, with its version's code: what `goalVersionAt` rebuilds a goal's versions from. */
    getGoalVersionPeriodsByUserId(userId: number): Promise<GoalVersionPeriod[]>;

    /** Full goals (with ranges, buckets, and periods) for the given goal ids. */
    getGoalsWithRelationsByIds(goalIds: number[]): Promise<fullTimeGoalType[]>;

    deleteGoalRangesByUserId(userId: number): Promise<boolean>;

    deleteGoalBucketsByBucketId(bucketId: number): Promise<boolean>;

    deleteGoalBucketsByUserId(userId: number): Promise<boolean>;

    deleteGoalPeriodsByUserId(userId: number): Promise<boolean>;

    deleteGoalsByUserId(userId: number): Promise<boolean>;
}
