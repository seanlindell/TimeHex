export type GoalRange = {
    Id: number;
    TimeGoalId: number;
    Minimum: number | null;
    Maximum: number | null;
    TimeType:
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
