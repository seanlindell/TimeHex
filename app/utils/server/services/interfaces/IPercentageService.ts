import type { DateTime } from "luxon";
import type { dataGoalStatusType } from "~~/shared/types/dataGoalStatus.interface";

/** A single day's percentage entry for the watch view. */
export type WatchDayPercentage = {
  date: string;
  day: string;
  percentage: string;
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
   */
  calculateDayPercentageFromRange(
    userId: number,
    date: DateTime,
    dayStart: number,
    dayEnd: number,
    markIncompleteAsFail: boolean,
  ): Promise<CalculatedDayPercentage>;

  getTodayPercentage(userId: number): Promise<number>;

  /**
   * Today's per-goal breakdown (in the user's timezone), shaped like the Day
   * Summary screen's goal blocks. Incomplete goals stay "incomplete" rather than
   * being failed, since the day is still in progress.
   */
  getTodayGoalStatuses(userId: number): Promise<dataGoalStatusType[]>;

  getRecentDayPercentages(userId: number): Promise<WatchDayPercentage[]>;
}
