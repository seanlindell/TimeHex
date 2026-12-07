import type { GoalOverride } from "~~/shared/types/service/GoalOverride";
import type { Goal } from "~~/shared/types/service/Goal";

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

  /**
   * The goal versions an override for `date` can be made on: the ones that
   * score that day, by the same rule `createOverride` checks. Empty for a date
   * that is not yyyy-MM-dd or that a time zone change skipped.
   */
  getGoalsScoringDate(userId: number, date: string): Promise<Goal[]>;

  createOverride(userId: number, input: GoalOverrideInput): Promise<GoalOverrideResult>;

  updateOverride(userId: number, overrideId: number, input: GoalOverrideInput): Promise<GoalOverrideResult>;

  deleteOverride(overrideId: number, userId: number): Promise<GoalOverrideResult>;
}
