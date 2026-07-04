export interface dayRecordType {
    totalPercentage: number | null,
    goalStatuses: {
        goalId: number | null,
        name: string | null,
        code: string | null,
        color: string | null,
        min: number | null,
        max: number | null,
        duration: number,
        weight: string | number | null,
        /** Set when a one-off override replaced the goal's range for this day. */
        overrideId: number | null,
        overrideReason: string | null,
        /** True on the day the goal was added or updated. */
        goalAddedUpdated: boolean,
    }[]
}
