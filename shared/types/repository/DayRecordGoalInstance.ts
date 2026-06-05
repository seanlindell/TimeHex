export type DayRecordGoalInstance = {
    id: number;
    day_record_id: number;
    time_goal_id: number;
    time_goal_exception: boolean;
    last_updated: string;
    duration: number;
    cached_time_minimum: number | null;
    cached_time_maximum: number | null;
};
