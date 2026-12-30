import type { ClockFormat } from "../../utils/clockFormat";
import type { DayCompletionStyle } from "../../utils/dayCompletionStyle";

export type Settings = {
    id: number;
    user_id: number;
    timezone_id: number;
    entry_fill_type: "end_time" | "start_time" | "split_time";
    goal_percentage_calculation_type: "weight_per_goal" | "weight_per_minute";
    forgotten_timer_hours: number;
    day_completion_style: DayCompletionStyle;
    clock_format: ClockFormat;
};
