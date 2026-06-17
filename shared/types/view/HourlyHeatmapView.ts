/** A single bucket referenced by the hourly heatmap (legend + cell colors). */
export type HourlyHeatmapBucket = {
    Id: number;
    Name: string;
    Color: string;
};

/**
 * The most frequently running bucket for each hour of the day in a month.
 *
 * `Weekly[dayIndex][hour]` is the id of the bucket with the most logged time in
 * that day-of-week/hour slot (dayIndex 0 = Sunday … 6 = Saturday, hour 0–23), or
 * `null` when nothing was logged. `Combined[hour]` is the same winner computed
 * across every day of the week (the single-column view).
 */
export type HourlyHeatmapView = {
    Buckets: HourlyHeatmapBucket[];
    Weekly: (number | null)[][];
    Combined: (number | null)[];
};
