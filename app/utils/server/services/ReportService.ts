import type { IReportService } from "./interfaces/IReportService";
import type { IBucketService } from "./interfaces/IBucketService";
import type { IEntryService } from "./interfaces/IEntryService";
import type { ITimezoneService } from "./interfaces/ITimezoneService";
import type { ITransactionManager } from "../interfaces/ITransactionManager";
import { nextCalendarDate } from "./timezoneTimeline";

interface ReportServiceDependencies {
    transactionManager: ITransactionManager;
    timezoneService: ITimezoneService;
    bucketService: IBucketService;
    entryService: IEntryService;
}

/** Date-based reports share the very same boundaries as daily percentages. */
export class ReportService implements IReportService {
    constructor(private dependencies: ReportServiceDependencies) {}

    async getBucketTotals(userId: number, startDate: string, endDate: string) {
        if (startDate > endDate) return [];
        // One snapshot for the zone history, the setting and both entry reads:
        // the totals sum the entries inside the range in one statement and
        // the ones crossing its edges in another, so an edit committing
        // between them could otherwise count an entry twice or not at all.
        return await this.dependencies.transactionManager.runReadOnlySnapshot(async () => {
            const timeline = await this.dependencies.timezoneService.getTimeline(userId);
            return await this.dependencies.bucketService.getBucketTotals(
                userId, timeline.boundary(startDate), timeline.boundary(nextCalendarDate(endDate)),
            );
        });
    }

    async getHourlyHeatmap(userId: number, startDate: string, endDate: string) {
        const timeline = await this.dependencies.timezoneService.getTimeline(userId);
        return await this.dependencies.entryService.getHourlyBucketHeatmap(
            userId, timeline.boundary(startDate), timeline.boundary(nextCalendarDate(endDate)), timeline,
        );
    }
}
