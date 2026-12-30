import type { Settings } from "~~/shared/types/repository/Settings";

/** A user's timezone id together with the resolved (nullable) timezone name. */
export type UserTimezone = {
    timezoneId: number;
    timezoneName: string | null;
};

/** The combined user + settings view used by the settings page. */
export type UserSettingsView = {
    username: string | null;
    email: string | null;
    emailVerified: boolean | null;
    timezone_id: number;
    entry_fill_type: Settings["entry_fill_type"];
    goal_percentage_calculation_type: Settings["goal_percentage_calculation_type"];
    day_completion_style: Settings["day_completion_style"];
    clock_format: Settings["clock_format"];
    forgotten_timer_hours: number;
};

export interface ISettingsRepository {

    getSettingsByUserId(userId: number): Promise<Settings | null>;

    /** The settings row, locked until the transaction ends, for a save that decides from the previous values. */
    getSettingsByUserIdForUpdate(userId: number): Promise<Settings | null>;

    getUserTimezone(userId: number): Promise<UserTimezone | null>;

    getUserSettingsView(userId: number): Promise<UserSettingsView | null>;

    createSettings(settings: Omit<Settings, "id" | "goal_percentage_calculation_type" | "day_completion_style" | "forgotten_timer_hours" | "clock_format">): Promise<boolean>;

    updateSettings(
        userId: number,
        fields: Partial<Pick<Settings, "timezone_id" | "entry_fill_type" | "goal_percentage_calculation_type" | "day_completion_style" | "forgotten_timer_hours" | "clock_format">>,
    ): Promise<boolean>;

    deleteSettingsByUserId(userId: number): Promise<boolean>;
}
