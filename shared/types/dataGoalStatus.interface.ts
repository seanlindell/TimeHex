export interface dataGoalStatusType {
    goalId: number;
    name: string;
    code: string;
    color: string;
    min: number | null;
    max: number | null;
    status: string;
    complete: boolean;
    duration: number;
    formattedDuration: string;
    /** Set when a one-off override replaced the goal's range for this day. */
    overrideId: number | null;
    overrideReason: string | null;
    /** True on the day the goal was added or updated. */
    goalAddedUpdated: boolean;
}
