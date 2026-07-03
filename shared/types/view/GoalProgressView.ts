export type GoalProgressView = {
    GoalId: number;
    Name: string;
    Code: string;
    Color: string;
    Min: number | null;
    Max: number | null;
    Status: string;
    Duration: number;
    FormattedDuration: string;
    /** Set when a one-off override replaced the goal's range for today. */
    OverrideId: number | null;
    OverrideReason: string | null;
};
