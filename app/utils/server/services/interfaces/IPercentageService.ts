import type { DateTime } from "luxon";
import type { dataGoalStatusType } from "~~/shared/types/dataGoalStatus.interface";
import type { GoalCompletionPointView } from "~~/shared/types/view/GoalCompletionPointView";
import type { Settings } from "~~/shared/types/repository/Settings";
import type { CountedEntry } from "../entryOwnership";

/** A single day's percentage entry for the watch view. */
export type WatchDayPercentage = {
  date: string;
  day: string;
  percentage: string;
};

/** One day requested from `calculateDayPercentages`. */
export type DayCalculationTarget = {
  date: DateTime;
  dayStart: number;
  nextDayStart: number;
  markIncompleteAsFail: boolean;
};

/** Optional inputs already fetched by a caller in the same transaction/snapshot. */
export type PreloadedDayInputs = {
  settings?: Settings | null;
  /** Entries already filtered and clamped to the day via `ownedEntries` (excluding the running timer). */
  countedEntries?: CountedEntry[];
  now?: number;
};

/** A day's per-goal breakdown plus the overall completion percentage. */
export type CalculatedDayPercentage = {
  totalPercentage: number;
  goalStatuses: {
    goalId: number;
    name: string;
    code: string;
    color: string;
    min: number | null;
    max: number | null;
    duration: number;
    weight: number;
    status: string;
    complete: boolean;
    formattedDuration: string;
    /** Set when a one-off override replaced the goal's range for this day. */
    overrideId: number | null;
    overrideReason: string | null;
    /** True on the day the goal was added or updated (its active period starts that day). */
    goalAddedUpdated: boolean;
  }[];
};

export interface IPercentageService {
  calculateDayPercentage(userId: number, date: DateTime): Promise<number>;

  /**
   * Core day calculation shared by the percentage and day-record flows: given a
   * resolved entry time range, builds the per-goal breakdown and overall
   * percentage. The caller supplies the range (each flow resolves day
   * boundaries with its own timezone handling) and whether incomplete goals
   * should be marked as failed.
   *
   * The range is half-open, `[dayStart, nextDayStart)`, as
   * `TimezoneTimeline.bounds` returns it.
   */
  calculateDayPercentageFromRange(
    userId: number,
    date: DateTime,
    dayStart: number,
    nextDayStart: number,
    markIncompleteAsFail: boolean,
    preloaded?: PreloadedDayInputs,
  ): Promise<CalculatedDayPercentage>;

  /**
   * Batch counterpart to `calculateDayPercentageFromRange`: loads entries,
   * goals, overrides, settings and (when an open day is included) the running
   * timer once for the whole span, then scores each day with the exact same
   * formula. Returns one result per requested day in the same order.
   */
  calculateDayPercentages(
    userId: number,
    days: readonly DayCalculationTarget[],
    options?: Pick<PreloadedDayInputs, "settings" | "now">,
  ): Promise<CalculatedDayPercentage[]>;

  getTodayPercentage(userId: number): Promise<number>;

  /**
   * Today's per-goal breakdown (in the user's timezone), shaped like the Day
   * Summary screen's goal blocks. Incomplete goals stay "incomplete" rather than
   * being failed, since the day is still in progress.
   */
  getTodayGoalStatuses(userId: number): Promise<dataGoalStatusType[]>;

  /**
   * Today's overall goal-completion percentage sampled minute-by-minute from the
   * start of the day to now (in the user's timezone). Each contributing entry
   * grows its goal's accumulated time linearly across the entry's span, so the
   * completion line rises smoothly rather than in blocky steps. The currently
   * running flow is folded in as a still-growing entry ending "now". Goals with a
   * maximum that runs overtime drop sharply at the moment they exceed it, then
   * continue with a negative slope — mirroring the day-percentage formula.
   */
  getTodayGoalCompletionSeries(userId: number): Promise<GoalCompletionPointView[]>;
}
