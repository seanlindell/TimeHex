export type SettingsView = {
    Username: string;
    Email: string;
    EmailVerified: boolean;
    TimezoneId: number;
    EntryFillType: "end_time" | "start_time" | "split_time";
    GoalPercentageCalculationType: "weight_per_goal" | "weight_per_minute";
};
