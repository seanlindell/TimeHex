import type { DateTime } from "luxon";

export interface IDayRecordService {
  getDayRecord(userId: number, date: DateTime, forceUpdate?: boolean): Promise<dayRecordType>;
}
