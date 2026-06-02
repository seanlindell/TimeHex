/** The timezone names in effect at the start and end of a given day for a user. */
export type DayTimezones = {
  StartTimeZoneName: string;
  EndTimeZoneName: string;
};

export interface ITimezoneService {
  getTimezonesForDay(userId: number, date: string): Promise<DayTimezones>;
}
