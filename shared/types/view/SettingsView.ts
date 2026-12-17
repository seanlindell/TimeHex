import type { DayCompletionStyle } from "../../utils/dayCompletionStyle";

export type SettingsView = {
    Username: string;
    Email: string;
    EmailVerified: boolean;
    TimezoneId: number;
    EntryFillType: "end_time" | "start_time" | "split_time";
    GoalPercentageCalculationType: "weight_per_goal" | "weight_per_minute";
    ForgottenTimerHours: number;
    DayCompletionStyle: DayCompletionStyle;
    /**
     * The address an email change is waiting on (#319), or null when none is
     * pending. `Email` stays the account's address until this one confirms.
     */
    PendingEmail: string | null;
    /** Epoch seconds the pending change's confirmation link stops working; null with no pending change. */
    PendingEmailExpiresAt: number | null;
};
