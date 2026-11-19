import type { DateTime } from "luxon";
import type { dayRecordType } from "~~/shared/types/dayRecord.interface";

export interface IDayRecordService {
  getDayRecord(userId: number, date: DateTime, forceUpdate?: boolean): Promise<dayRecordType>;

  /**
   * One record per day from `startDate` through `endDate` inclusive, both ISO
   * dates; none at all when the range is backwards or longer than
   * `MAX_RECORD_RANGE_DAYS`.
   */
  getDayRecordsForRange(userId: number, startDate: string, endDate: string): Promise<dayRecordType[]>;

  /**
   * Drops the cached records from `fromDate` through `toDate` (ISO dates,
   * inclusive) in a constant number of statements, however long the range;
   * each day is recomputed when it is next read, since a missing record always
   * is. For a write spanning more days than are worth recomputing inline;
   * like a refresh, call it after the write has committed.
   */
  invalidateDayRecords(userId: number, fromDate: string, toDate: string): Promise<void>;
}
