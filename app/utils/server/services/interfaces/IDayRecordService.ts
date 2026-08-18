import type { DateTime } from "luxon";
import type { dayRecordType } from "~~/shared/types/dayRecord.interface";

export interface IDayRecordService {
  getDayRecord(userId: number, date: DateTime, forceUpdate?: boolean): Promise<dayRecordType>;

  /** One record per day from `startDate` through `endDate` inclusive, both ISO dates. */
  getDayRecordsForRange(userId: number, startDate: string, endDate: string): Promise<dayRecordType[]>;
}
