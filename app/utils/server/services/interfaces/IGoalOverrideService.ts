import type { GoalOverride } from "~~/shared/types/service/GoalOverride";

/** The values submitted when creating or editing a goal override. */
export type GoalOverrideInput = {
  timeGoalId: number;
  /** ISO date (yyyy-MM-dd) the override applies to, in the user's timezone. */
  date: string;
  minimum: number | null;
  maximum: number | null;
  reason: string;
};

/** Outcome of an override write; `error` is user-facing copy for rejections. */
export type GoalOverrideResult = {
  success: boolean;
  error: string | null;
};

export interface IGoalOverrideService {
  getOverrideById(overrideId: number, userId: number): Promise<GoalOverride | null>;

  createOverride(userId: number, input: GoalOverrideInput): Promise<GoalOverrideResult>;

  updateOverride(userId: number, overrideId: number, input: GoalOverrideInput): Promise<GoalOverrideResult>;

  deleteOverride(overrideId: number, userId: number): Promise<GoalOverrideResult>;
}
