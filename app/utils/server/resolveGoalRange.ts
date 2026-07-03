import type { fullTimeGoalType } from "~~/shared/types/fullTimeGoal.interface";
import type { GoalOverride } from "~~/shared/types/repository/GoalOverride";

/**
 * The min/max window a goal is held to on a given day: the goal range matching
 * the day of week, unless a one-off override replaces it for that day.
 *
 * `dayOfWeek` is a luxon weekday (1 = Monday .. 7 = Sunday).
 */
export default function resolveGoalRange(
    timeGoal: Pick<fullTimeGoalType, "timeGoalRanges">,
    dayOfWeek: number,
    override?: GoalOverride,
): { minimum: number | null; maximum: number | null } {
    if (override != null) {
        return { minimum: override.minimum, maximum: override.maximum };
    }

    const isWeekend = dayOfWeek === 6 || dayOfWeek === 7;

    switch (timeGoal.timeGoalRanges[0]?.time_type) {
        case "all_days":
            return {
                minimum: timeGoal.timeGoalRanges[0]?.minimum ?? null,
                maximum: timeGoal.timeGoalRanges[0]?.maximum ?? null,
            };
        case "weekdays":
        case "weekends":
            return {
                minimum: timeGoal.timeGoalRanges[isWeekend ? 1 : 0]?.minimum ?? null,
                maximum: timeGoal.timeGoalRanges[isWeekend ? 1 : 0]?.maximum ?? null,
            };
        case "monday":
        case "tuesday":
        case "wednesday":
        case "thursday":
        case "friday":
        case "saturday":
        case "sunday":
            return {
                minimum: timeGoal.timeGoalRanges[dayOfWeek - 1]?.minimum ?? null,
                maximum: timeGoal.timeGoalRanges[dayOfWeek - 1]?.maximum ?? null,
            };
    }

    return { minimum: null, maximum: null };
}
