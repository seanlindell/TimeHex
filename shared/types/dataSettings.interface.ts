export interface dataSettingsType {
    id: number;
    user_id: number;
    timezone_id: number;
    username: string;
    email: string;
    emailVerified: boolean;
    entry_fill_type: "end_time" | "start_time" | "split_time";
    goal_percentage_calculation_type: "weight_per_goal" | "weight_per_minute";
}