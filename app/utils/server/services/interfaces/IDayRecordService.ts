import type { DateTime } from "luxon";
import type { dayRecordType } from "~~/shared/types/dayRecord.interface";

export interface IDayRecordService {
  getDayRecord(userId: number, date: DateTime, forceUpdate?: boolean): Promise<dayRecordType>;
}
