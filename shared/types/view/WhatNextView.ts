/**
 * "What next?" (`GET /api/goal/whatnext`): every active bucket ranked by how
 * much spending the next few minutes in it, starting now, would change today's
 * goal-completion percentage, plus what each goal still needs today.
 *
 * Durations are seconds; percentages are percentage points rounded to two
 * decimals.
 */

/** Where a goal's time today sits against its range for the day. */
export type WhatNextGoalStatus = "complete" | "incomplete" | "over";

/** One goal counted today, and how far it still has to go. */
export type WhatNextGoalView = {
    GoalId: number;
    Name: string;
    Code: string;
    Color: string;
    Weight: number;
    /** Today's minimum, after any one-off override; null when the goal has none. */
    Minimum: number | null;
    /** Today's maximum, after any one-off override; null when the goal has none. */
    Maximum: number | null;
    /** Time counted towards the goal today, the running timer's time so far included. */
    Duration: number;
    Status: WhatNextGoalStatus;
    /** Time still needed to reach the minimum: 0 once reached, null with no minimum. */
    RemainingToMinimum: number | null;
    /**
     * Time that can still go in before the goal passes its maximum, capped at
     * the time left today: how long its range stays open today. 0 at or past
     * the maximum; null with no maximum.
     */
    RoomBeforeMaximum: number | null;
    /** False when the minimum needs more time than is left before midnight. */
    MinimumReachableToday: boolean;
};

/** What the window would do to one goal the bucket feeds. */
export type WhatNextGoalEffectView = {
    GoalId: number;
    Name: string;
    Code: string;
    Color: string;
    /** This goal's part of the bucket's `Gain`, rounded independently to two decimals; parts may not sum exactly to the rounded total. */
    Gain: number;
    DurationAfter: number;
    StatusAfter: WhatNextGoalStatus;
    /** As `RemainingToMinimum`, after the window. */
    RemainingToMinimumAfter: number | null;
    /** True when the goal would end the window past its maximum. */
    OverMaximumAfter: boolean;
};

/** One bucket, and what the window spent in it would do to today. */
export type WhatNextSuggestionView = {
    BucketId: number;
    Name: string;
    Code: string;
    Color: string;
    /** The timer is running in this bucket now, so the suggestion is to keep going. */
    IsRunning: boolean;
    /** Today's percentage after the window. */
    Percentage: number;
    /**
     * Points gained from the unrounded before/after percentages, then rounded
     * to two decimals; may differ from `Percentage - CurrentPercentage` because
     * those fields are rounded separately. Negative when the window costs.
     */
    Gain: number;
    /** Every goal the bucket feeds, in goal order. Empty when it feeds none. */
    Goals: WhatNextGoalEffectView[];
};

export type WhatNextView = {
    /** The window asked for. */
    RequestedSeconds: number;
    /** The window simulated: the one asked for, cut short at midnight. */
    WindowSeconds: number;
    /** True when midnight cuts the window short. */
    EndsAtMidnight: boolean;
    /** Time from now until the account's day ends. */
    SecondsLeftToday: number;
    CalculationType: "weight_per_goal" | "weight_per_minute" | null;
    /** Today's percentage now, counting the running timer's time so far. */
    CurrentPercentage: number;
    /** The bucket the timer is running in, or null when none is. */
    RunningBucketId: number | null;
    /** Every goal counted today, in goal order. */
    Goals: WhatNextGoalView[];
    /** Every active bucket, best first. */
    Suggestions: WhatNextSuggestionView[];
};
