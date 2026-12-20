import { describe, expect, it, vi } from "vitest";
import { DateTime } from "luxon";
import { affectedCacheDates } from "~~/app/utils/server/services/affectedCacheDates";
import { TimezoneTimeline } from "~~/app/utils/server/services/timezoneTimeline";
import { DayCacheService } from "~~/app/utils/server/services/DayCacheService";
import { mockDayRecordRepository, mockTimezoneService, mockTransactionManager } from "../helpers/mocks";

const sec = (iso: string) => DateTime.fromISO(iso, { zone: "utc" }).toSeconds();
describe("affectedCacheDates", () => {
    it.each([
        ["2026-06-01T23:00Z", "2026-06-04T01:00Z", ["2026-06-01", "2026-06-02", "2026-06-03", "2026-06-04"]],
        ["2026-06-01T23:00Z", "2026-06-02T00:00Z", ["2026-06-01", "2026-06-02"]],
    ])("covers multi-day and boundary intervals %s to %s", (start, end, expected) => {
        expect(affectedCacheDates(new TimezoneTimeline([], "UTC"), [{ start: sec(start), end: sec(end) }])).toEqual(expected);
    });
    it("walks civil dates through the 23-hour DST day", () => {
        expect(affectedCacheDates(new TimezoneTimeline([], "America/New_York"), [{ start: sec("2026-03-08T05:01Z"), end: sec("2026-03-09T04:01Z") }])).toEqual(["2026-03-08", "2026-03-09"]);
    });
    it("uses #252 first-crossing dates during a repeated evening after travel west", () => {
        const timeline = new TimezoneTimeline([{ ChangedAt: 0, Zone: "Asia/Tokyo" }, { ChangedAt: sec("2026-11-09T20:00Z"), Zone: "America/Los_Angeles" }], "UTC");
        expect(affectedCacheDates(timeline, [{ start: sec("2026-11-09T21:00Z"), end: sec("2026-11-09T22:00Z") }])).toEqual(["2026-11-10"]);
    });
    it("unions the old and new intervals", () => {
        const timeline = new TimezoneTimeline([], "UTC");
        expect(affectedCacheDates(timeline, [{ start: sec("2026-06-01T10:00Z"), end: sec("2026-06-01T11:00Z") }, { start: sec("2026-06-08T10:00Z"), end: sec("2026-06-08T11:00Z") }])).toEqual(["2026-06-01", "2026-06-08"]);
    });
});
describe("DayCacheService", () => {
    it("locks, writes and invalidates inside one transaction without eager recomputation", async () => {
        const repository = mockDayRecordRepository();
        const order: string[] = [];
        const transactionManager = mockTransactionManager();
        vi.mocked(transactionManager.run).mockImplementation(async work => { order.push("begin"); const result = await work(); order.push("commit"); return result; });
        vi.mocked(repository.lockUserCache).mockImplementation(async () => { order.push("lock"); });
        vi.mocked(repository.invalidateCache).mockImplementation(async () => { order.push("invalidate"); });
        const cache = new DayCacheService({ transactionManager, dayRecordRepository: repository, timezoneService: mockTimezoneService() });
        await cache.mutate(1, async () => { order.push("write"); });
        expect(transactionManager.run).toHaveBeenCalledWith(expect.any(Function), 1);
        expect(order).toEqual(["begin", "lock", "write", "invalidate", "commit"]);
    });
});
