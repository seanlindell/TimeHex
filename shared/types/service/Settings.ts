export type Settings = {
    Id: number;
    UserId: number;
    TimezoneId: number;
    EntryFillType: "end_time" | "start_time" | "split_time";
    GoalPercentageCalculationType: "weight_per_goal" | "weight_per_minute";
};
