import type { Timezone } from "~~/shared/types/service/Timezone";

/** The timezone names in effect at the start and end of a given day for a user. */
export type DayTimezones = {
  StartTimeZoneName: string;
  EndTimeZoneName: string;
};

export interface ITimezoneService {
  getAllTimezones(): Promise<Timezone[]>;

  getTimezonesForDay(userId: number, date: string): Promise<DayTimezones>;

  /** The timezone name in effect for the user at a given epoch-seconds instant. */
  getTimezoneNameAt(userId: number, timestamp: number): Promise<string>;
}
