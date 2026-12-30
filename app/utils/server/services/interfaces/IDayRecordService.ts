import type { DateTime } from "luxon";
import type { dayRecordType } from "~~/shared/types/dayRecord.interface";
import type { WatchDayPercentage } from "./IPercentageService";

export interface IDayRecordService {
  getDayRecord(userId: number, date: DateTime, forceUpdate?: boolean): Promise<dayRecordType>;

  /**
   * One record per day from `startDate` through `endDate` inclusive, both ISO
   * dates; none at all when the range is backwards or longer than
   * `MAX_RECORD_RANGE_DAYS`.
   */
  getDayRecordsForRange(userId: number, startDate: string, endDate: string): Promise<dayRecordType[]>;

  /**
   * Goal completion percentages for the last seven days ending with today (the
   * watch endpoint). Reads closed past days from the day cache and computes
   * only missing days and today.
   */
  getRecentDayPercentages(userId: number): Promise<WatchDayPercentage[]>;
}
