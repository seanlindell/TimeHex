import type { BucketTotalView } from "~~/shared/types/view/BucketTotalView";
import type { HourlyHeatmapView } from "~~/shared/types/view/HourlyHeatmapView";
import type { QueryRangeView } from "~~/shared/types/view/QueryRangeView";

export interface IReportService {
    getBucketTotals(userId: number, startDate: string, endDate: string): Promise<BucketTotalView[]>;
    getHourlyHeatmap(userId: number, startDate: string, endDate: string): Promise<HourlyHeatmapView>;
    /**
     * Resolves a calendar month's `[StartTime, EndTime]` query range through the
     * account's timezone timeline (matching `getBucketTotals`). Omit `month` for
     * the account's current civil month at `nowSeconds`. Bounds before the
     * Unix epoch are clamped to zero for the entry query API.
     */
    getMonthQueryRange(
        userId: number,
        month?: { year: number; month: number },
        nowSeconds?: number,
    ): Promise<QueryRangeView>;
}
