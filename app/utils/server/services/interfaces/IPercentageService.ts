import type { DateTime } from "luxon";

/** A single day's percentage entry for the watch view. */
export type WatchDayPercentage = {
  date: string;
  day: string;
  percentage: string;
};

export interface IPercentageService {
  calculateDayPercentage(userId: number, date: DateTime): Promise<number>;

  getTodayPercentage(userId: number): Promise<number>;

  getRecentDayPercentages(userId: number): Promise<WatchDayPercentage[]>;
}
