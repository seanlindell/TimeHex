import type { Goal } from "~~/shared/types/service/Goal";
import type { GoalRange } from "~~/shared/types/service/GoalRange";
import type { EditGoalView } from "~~/shared/types/view/EditGoalView";
import type { GoalProgressView } from "~~/shared/types/view/GoalProgressView";
import type { fullTimeGoalType } from "~~/shared/types/fullTimeGoal.interface";

/** The values submitted when creating or editing a goal. */
export type GoalInput = {
  name: string;
  code: string;
  color: string;
  weight: number;
  favorite: boolean;
  buckets: number[];
  goalRanges: GoalRange[];
};

export interface IGoalService {
  getActiveGoals(userId: number): Promise<Goal[]>;

  getGoalById(goalId: number, userId: number): Promise<EditGoalView | null>;

  getGoalRanges(goalId: number, userId: number): Promise<GoalRange[]>;

  createGoal(userId: number, input: GoalInput): Promise<boolean>;

  updateGoal(userId: number, goalId: number, input: GoalInput): Promise<boolean>;

  deleteGoal(goalId: number, userId: number): Promise<boolean>;

  getActiveGoalsWithRelations(userId: number, timestamp?: number): Promise<fullTimeGoalType[]>;

  getProgress(userId: number): Promise<GoalProgressView[]>;
}
