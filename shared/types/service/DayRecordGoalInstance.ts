export type DayRecordGoalInstance = {
    Id: number;
    DayRecordId: number;
    TimeGoalId: number;
    LastUpdated: string;
    Duration: number;
    CachedTimeMinimum: number | null;
    CachedTimeMaximum: number | null;
};
