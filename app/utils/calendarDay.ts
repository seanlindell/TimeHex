/**
 * How the calendar marks a day and its goals. Today is still in progress
 * (#290, GOAL-7), as on the day page and the Goals widget: a goal short of
 * its minimum is not failed until the day closes, and today's partial score
 * stays out of the month's average.
 */

/** A goal's line in a calendar cell, reduced to what its mark reads. */
type CalendarGoal = { duration: number; min: number | null; max: number | null };

/**
 * ✅ when the goal is inside its range, ❌ when it missed it, and "—" for a
 * goal short of its minimum on a day still in progress. A goal over its
 * maximum is ❌ even today: more time cannot bring it back.
 */
export function calendarGoalMark(goal: CalendarGoal, inProgress: boolean): "✅" | "❌" | "—" {
    if (goal.max != null && goal.duration > goal.max) return "❌";
    if (goal.min != null && goal.duration < goal.min) return inProgress ? "—" : "❌";
    return "✅";
}

/** A calendar day, reduced to what the month's average reads. */
type CalendarDay = { month: number; isToday: boolean; dayRecord?: { totalPercentage: number | null } | undefined };

/**
 * The mean score of the month's closed days, or null when none has a score.
 * Days of the neighbouring months shown in the grid, days with no score, and
 * today are left out.
 */
export function monthAveragePercentage(days: readonly CalendarDay[], month: number): number | null {
    let total = 0;
    let count = 0;
    for (const day of days) {
        const percentage = day.dayRecord?.totalPercentage;
        if (percentage == null || day.month !== month || day.isToday) continue;
        total += percentage;
        count++;
    }
    return count === 0 ? null : total / count;
}
