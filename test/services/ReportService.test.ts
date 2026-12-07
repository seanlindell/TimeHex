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

    it("selects the account's current civil month in getMonthQueryRange and resolves explicit historical months", async () => {
        const timezoneService = mockTimezoneService();
        const clock = new TimezoneTimeline([
            { ChangedAt: 0, Zone: "America/Los_Angeles" },
            { ChangedAt: Date.parse("2026-11-15T12:00:00Z") / 1000, Zone: "America/New_York" },
        ], "America/New_York");
        vi.mocked(timezoneService.getTimeline).mockResolvedValue(clock);
        const bucketService = { getBucketTotals: vi.fn().mockResolvedValue([]) } as unknown as IBucketService;
        const entryService = { getHourlyBucketHeatmap: vi.fn().mockResolvedValue({ Buckets: [] }) } as unknown as IEntryService;
        const service = new ReportService({ timezoneService, bucketService, entryService });

        // At 2026-12-01T02:00:00Z it is already December in UTC, but still Nov 30 21:00 in NY.
        const nowSeconds = Date.parse("2026-12-01T02:00:00Z") / 1000;
        const current = await service.getMonthQueryRange(7, undefined, nowSeconds);
        expect(current).toEqual({
            StartTime: Date.parse("2026-11-01T07:00:00Z") / 1000, // LA midnight
            EndTime: Date.parse("2026-12-01T05:00:00Z") / 1000, // NY midnight
        });

        // Explicit historical month request in December still resolves November through the same timeline.
        const historical = await service.getMonthQueryRange(7, { year: 2026, month: 11 });
        expect(historical).toEqual(current);
    });

    it("clamps a current month starting before the Unix epoch", async () => {
        const timezoneService = mockTimezoneService();
        vi.mocked(timezoneService.getTimeline).mockResolvedValue(new TimezoneTimeline([], "Asia/Tokyo"));
        const service = new ReportService({
            timezoneService,
            bucketService: {} as IBucketService,
            entryService: {} as IEntryService,
        });

        await expect(service.getMonthQueryRange(7, undefined, 0)).resolves.toEqual({
            StartTime: 0,
            EndTime: 2646000,
        });
    });
});
