import type { ClockFormat } from "../../utils/clockFormat";
import type { DayCompletionStyle } from "../../utils/dayCompletionStyle";

export type Settings = {
    Id: number;
    UserId: number;
    TimezoneId: number;
    EntryFillType: "end_time" | "start_time" | "split_time";
    GoalPercentageCalculationType: "weight_per_goal" | "weight_per_minute";
    ForgottenTimerHours: number;
    DayCompletionStyle: DayCompletionStyle;
    ClockFormat: ClockFormat;
};
