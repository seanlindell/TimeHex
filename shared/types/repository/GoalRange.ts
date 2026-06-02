export type GoalRange = {
    id: number;
    time_goal_id: number;
    minimum: number | null;
    maximum: number | null;
    time_type:
        | "all_days"
        | "monday"
        | "tuesday"
        | "wednesday"
        | "thursday"
        | "friday"
        | "saturday"
        | "sunday"
        | "weekdays"
        | "weekends";
};
