export interface fullTimeGoalType {
	code: string;
    id: number;
    name: string;
    user_id: number;
    color: string;
    favorite: boolean;
    weight: string; // For some reason, drizzle pulls this as a string, not a number from the database. Convert to a number as needed.
    hash: string | null;
    timeGoalBuckets: {
        id: number;
        time_bucket_id: number;
        time_goal_id: number;
        timeBucket: {
            code: string;
            id: number;
            name: string;
            user_id: number;
            color: string;
        };
    }[];
    timeGoalRanges: {
        id: number;
        time_goal_id: number;
        minimum: number | null;
        maximum: number | null;
        time_type: "all_days" | "monday" | "tuesday" | "wednesday" | "thursday" | "friday" | "saturday" | "sunday" | "weekdays" | "weekends";
    }[];
    timeGoalPeriods: {
        end_time: number | null;
        start_time: number;
        id: number;
        user_id: number;
        time_goal_id: number;
    }[];
}