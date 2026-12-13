/**
 * The day-percentage formula, as pure functions.
 *
 * `PercentageService` used to carry this formula twice, once inline in
 * `calculateDayPercentageFromRange` (the day reports and the day-record cache)
 * and once in the completion-over-time series. Both now call these functions,
 * and so does `SuggestionService`, which runs the formula on hypothetical
 * durations to rank buckets. There is one copy of the arithmetic, so a
 * suggestion can never disagree with the percentage the day then shows.
 *
 * The functions add each goal's share in the order given, with the same
 * operations the inline code used, so the results are bit-for-bit what they
 * were before the extraction (`test/utils/dayPercentageMath.test.ts` holds the
 * old code as an oracle).
 */

/** Where a goal's accumulated duration sits against its day's range. */
export type GoalDayStatus = "complete" | "incomplete" | "over";

/** The two ways an account can weigh its goals into the day's percentage. */
export type PercentageCalculationType = "weight_per_goal" | "weight_per_minute";

/** A goal reduced to what the formula reads: today's duration, range and weight. */
export type GoalProgress = {
    /** Seconds counted towards the goal on the day. */
    duration: number;
    /** The day's minimum in seconds (after any override), or null for none. */
    min: number | null;
    /** The day's maximum in seconds (after any override), or null for none. */
    max: number | null;
    weight: number;
};

/** The day's percentage before the division: `numerator / denominator * 100`. */
export type PercentageParts = {
    numerator: number;
    denominator: number;
};

export function isPercentageCalculationType(value: unknown): value is PercentageCalculationType {
    return value === "weight_per_goal" || value === "weight_per_minute";
}

/**
 * A duration inside `[min, max]` is complete (either bound may be absent);
 * past the maximum it is over; anything else is still incomplete.
 */
export function goalDayStatus(duration: number, min: number | null, max: number | null): GoalDayStatus {
    if ((max == null || duration <= max) && (min == null || duration >= min)) return "complete";
    if (max != null && duration > max) return "over";
    return "incomplete";
}

/**
 * One goal's share of the day's percentage: what it adds to the numerator and
 * to the denominator.
 *
 * - `weight_per_goal`: every goal puts its weight in the denominator. A
 *   complete goal adds its whole weight; an incomplete one the fraction of its
 *   minimum reached; an over one *subtracts* its weight times the fraction it
 *   overran by. So crossing a maximum is a cliff, from +weight to just below 0.
 * - `weight_per_minute`: every goal puts `minimum × weight` in the
 *   denominator. A complete goal adds the same; an incomplete one its minutes
 *   so far times its weight; an over one subtracts its overrun times its weight.
 */
export function goalPercentageShare(goal: GoalProgress, calculationType: PercentageCalculationType): PercentageParts {
    const status = goalDayStatus(goal.duration, goal.min, goal.max);

    if (calculationType === "weight_per_goal") {
        let numerator = 0;
        if (status === "complete") {
            numerator = goal.weight;
        } else if (goal.max != null && goal.duration > goal.max && goal.max > 0) {
            numerator = -(goal.weight * (goal.duration - goal.max) / goal.max);
        } else if (goal.min != null && goal.duration < goal.min && goal.min > 0) {
            numerator = goal.weight * goal.duration / goal.min;
        }
        return { numerator, denominator: goal.weight };
    }

    const minimumTime = (goal.min ?? 0) * goal.weight;
    let numerator: number;
    if (status === "complete") {
        numerator = minimumTime;
    } else if (status === "over") {
        numerator = -((goal.duration - (goal.max ?? 0)) * goal.weight);
    } else {
        numerator = goal.duration * goal.weight;
    }
    return { numerator, denominator: minimumTime };
}

/**
 * The type the formula actually scores with: `weight_per_minute` when no goal
 * has a minimum budget (`minimum × weight`) to divide by falls back to
 * `weight_per_goal`.
 */
export function effectiveCalculationType(goals: readonly GoalProgress[], calculationType: PercentageCalculationType): PercentageCalculationType {
    return calculationType === "weight_per_minute" && !goals.some((goal) => (goal.min ?? 0) * goal.weight > 0)
        ? "weight_per_goal"
        : calculationType;
}

/** The sum of every goal's share, added in the order given. */
export function dayPercentageParts(goals: readonly GoalProgress[], calculationType: PercentageCalculationType): PercentageParts {
    const effectiveType = effectiveCalculationType(goals, calculationType);
    let numerator = 0;
    let denominator = 0;
    for (const goal of goals) {
        const share = goalPercentageShare(goal, effectiveType);
        denominator += share.denominator;
        numerator += share.numerator;
    }
    return { numerator, denominator };
}

/**
 * `numerator / denominator * 100`, or 0 when that is not a finite number:
 * a denominator that is not positive (every goal weighted 0) or a malformed
 * stored weight.
 */
export function finitePercentage(numerator: number, denominator: number): number {
    if (!(denominator > 0) || !Number.isFinite(numerator) || !Number.isFinite(denominator)) return 0;
    const result = numerator / denominator * 100;
    return Number.isFinite(result) ? result : 0;
}

/** A stored goal weight as the formula reads it: a positive number, or 0. */
export function finiteWeight(value: string | number): number {
    const weight = Number(value);
    return Number.isFinite(weight) && weight > 0 ? weight : 0;
}

/**
 * The day's percentage: 0 with no goals or an unknown calculation type,
 * otherwise `finitePercentage` of the summed shares. The same result
 * `calculateDayPercentageFromRange` gives.
 */
export function finiteDayPercentage(goals: readonly GoalProgress[], calculationType: string | null | undefined): number {
    if (goals.length === 0 || !isPercentageCalculationType(calculationType)) return 0;

    const { numerator, denominator } = dayPercentageParts(goals, calculationType);
    return finitePercentage(numerator, denominator);
}

/**
 * Seconds of `entries` that count towards a goal fed by `bucketIds`, summed
 * the way the day calculation sums them: once per goal bucket, so a bucket
 * listed twice on a goal counts twice, exactly as before.
 */
export function sumGoalDuration(
    bucketIds: readonly number[],
    entries: readonly { time_bucket_id: number | null; start_time: number; end_time: number }[],
): number {
    let sum = 0;
    for (const bucketId of bucketIds) {
        for (const entry of entries) {
            if (entry.time_bucket_id === bucketId) {
                sum += entry.end_time - entry.start_time;
            }
        }
    }
    return sum;
}
