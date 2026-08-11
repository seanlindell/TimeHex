/**
 * A single labelled slice of tracked time, as the charts consume it.
 *
 * Durations stay in **seconds** all the way to the chart so tooltips can render an
 * exact `formatDuration` string; each chart converts to hours only for its axis.
 */
export interface ChartCategory {
	Label: string;
	Color: string;
	Seconds: number;
}
