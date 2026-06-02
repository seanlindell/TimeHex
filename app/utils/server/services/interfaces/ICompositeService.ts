/** The combined day view: entries, goal statuses, and the day percentage. */
export type DayCompositeView = {
  entries: dataTimeEntryType[];
  goalStatuses: dataGoalStatusType[];
  dayPercentage: number;
};

export interface ICompositeService {
  getDayComposite(userId: number, date: string): Promise<DayCompositeView>;
}
