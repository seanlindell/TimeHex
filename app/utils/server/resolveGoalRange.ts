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

    const weekday = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"][dayOfWeek - 1];
    const range = timeGoal.timeGoalRanges.find(range => range.time_type === weekday)
        ?? timeGoal.timeGoalRanges.find(range => range.time_type === (isWeekend ? "weekends" : "weekdays"))
        ?? timeGoal.timeGoalRanges.find(range => range.time_type === "all_days");
    return { minimum: range?.minimum ?? null, maximum: range?.maximum ?? null };
}
