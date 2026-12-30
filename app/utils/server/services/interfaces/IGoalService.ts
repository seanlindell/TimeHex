import type { Goal } from "~~/shared/types/service/Goal";
import type { GoalRange } from "~~/shared/types/service/GoalRange";
import type { EditGoalView } from "~~/shared/types/view/EditGoalView";
import type { GoalProgressView } from "~~/shared/types/view/GoalProgressView";
import type { fullTimeGoalType } from "~~/shared/types/fullTimeGoal.interface";
import type { WriteResult } from "./WriteResult";

/**
 * The values submitted when creating or editing a goal.
 *
 * Every field is `unknown` because a request body is whatever the client
 * posted: the service validates each one before it reaches the database, and
 * the type is what stops it from using a raw field by accident.
 */
export type GoalInput = {
  name: unknown;
  code: unknown;
  color: unknown;
  weight: unknown;
  favorite: unknown;
  buckets: unknown;
  goalRanges: unknown;
};

export interface IGoalService {
  getActiveGoals(userId: number): Promise<Goal[]>;

  getGoalById(goalId: number, userId: number): Promise<EditGoalView | null>;

  getGoalRanges(goalId: number, userId: number): Promise<GoalRange[]>;

  createGoal(userId: number, input: GoalInput): Promise<WriteResult>;

  updateGoal(userId: number, goalId: number, input: GoalInput): Promise<WriteResult>;

  deleteGoal(goalId: number, userId: number): Promise<WriteResult>;

  getActiveGoalsWithRelations(userId: number, timestamp?: number): Promise<fullTimeGoalType[]>;

  getGoalsWithRelationsActiveBetween(userId: number, startTime: number, endTime: number): Promise<fullTimeGoalType[]>;

  getProgress(userId: number): Promise<GoalProgressView[]>;
}
