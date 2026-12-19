/** A reporting day's boundaries in the account's timezone history, in Unix seconds. */
export interface DayBoundsView {
	/** First instant of the day, inclusive. */
	DayStart: number;
	/** First instant of the next day, exclusive (equals `DayStart` when the date was skipped). */
	NextDayStart: number;
	/** 09:00 on the day in its opening timezone, clamped to `[DayStart, NextDayStart]`. */
	Morning: number;
}
