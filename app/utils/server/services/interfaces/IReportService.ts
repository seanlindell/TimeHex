import type { BucketTotalView } from "~~/shared/types/view/BucketTotalView";
import type { HourlyHeatmapView } from "~~/shared/types/view/HourlyHeatmapView";

export interface IReportService {
    getBucketTotals(userId: number, startDate: string, endDate: string): Promise<BucketTotalView[]>;
    getHourlyHeatmap(userId: number, startDate: string, endDate: string): Promise<HourlyHeatmapView>;
}
