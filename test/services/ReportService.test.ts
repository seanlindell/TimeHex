import { describe, it, expect, vi } from "vitest";
import { ReportService } from "~~/app/utils/server/services/ReportService";
import { TimezoneTimeline } from "~~/app/utils/server/services/timezoneTimeline";
import type { IBucketService } from "~~/app/utils/server/services/interfaces/IBucketService";
import type { IEntryService } from "~~/app/utils/server/services/interfaces/IEntryService";
import { mockTimezoneService, mockTransactionManager } from "../helpers/mocks";

describe("ReportService", () => {
    it("uses the same historical range for both report readers, loading history once each", async () => {
        const timezoneService = mockTimezoneService();
        const clock = new TimezoneTimeline([
            { ChangedAt: 0, Zone: "America/New_York" },
            { ChangedAt: Date.parse("2026-11-10T02:00Z") / 1000, Zone: "America/Los_Angeles" },
        ], "America/Los_Angeles");
        vi.mocked(timezoneService.getTimeline).mockResolvedValue(clock);
        const bucketService = { getBucketTotals: vi.fn().mockResolvedValue([]) } as unknown as IBucketService;
        const entryService = { getHourlyBucketHeatmap: vi.fn().mockResolvedValue({ Buckets: [] }) } as unknown as IEntryService;
        const transactionManager = mockTransactionManager();
        const service = new ReportService({ transactionManager, timezoneService, bucketService, entryService });
        await service.getBucketTotals(7, "2026-11-09", "2026-11-09");
        await service.getHourlyHeatmap(7, "2026-11-09", "2026-11-09");
        const start = Date.parse("2026-11-09T05:00Z") / 1000;
        const end = Date.parse("2026-11-10T08:00Z") / 1000;
        expect(bucketService.getBucketTotals).toHaveBeenCalledExactlyOnceWith(7, start, end);
        expect(entryService.getHourlyBucketHeatmap).toHaveBeenCalledExactlyOnceWith(7, start, end, clock);
        expect(timezoneService.getTimeline).toHaveBeenCalledTimes(2);
        // The bucket totals read everything in one snapshot.
        expect(transactionManager.runReadOnlySnapshot).toHaveBeenCalledTimes(1);
    });
});
