import { describe, it, expect, beforeEach, vi } from "vitest";
import { DateTime } from "luxon";
import { TimezoneService } from "~~/app/utils/server/services/TimezoneService";
import { TimezoneTimeline, nextCalendarDate } from "~~/app/utils/server/services/timezoneTimeline";
import { mockTimezoneRepository, mockSettingsRepository } from "../helpers/mocks";

const seconds = (iso: string) => DateTime.fromISO(iso, { zone: "utc" }).toSeconds();
const timeline = (before: string, after: string, at: string) => new TimezoneTimeline([
    { ChangedAt: 0, Zone: before }, { ChangedAt: seconds(at), Zone: after },
], after);

describe("TimezoneService", () => {
    const timezoneRepository = mockTimezoneRepository();
    const settingsRepository = mockSettingsRepository();
    const service = new TimezoneService({ timezoneRepository, settingsRepository });

    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(timezoneRepository.getTimezoneHistory).mockResolvedValue([]);
    });

    it("maps repository rows to service models", async () => {
        vi.mocked(timezoneRepository.getAllTimezones).mockResolvedValue([{ id: 1, name: "Asia/Tokyo" }]);
        expect(await service.getAllTimezones()).toEqual([{ Id: 1, Name: "Asia/Tokyo" }]);
    });

    it("uses settings with no history and reads history once for an entire range", async () => {
        vi.mocked(settingsRepository.getUserTimezone).mockResolvedValue({ timezoneId: 1, timezoneName: "America/Chicago" });
        const clock = await service.getTimeline(7);
        for (let d = 1; d <= 30; d++) clock.bounds(`2026-06-${String(d).padStart(2, "0")}`);
        expect(clock.boundary("2026-06-13")).toBe(seconds("2026-06-13T05:00Z"));
        expect(timezoneRepository.getTimezoneHistory).toHaveBeenCalledExactlyOnceWith(7);
        expect(settingsRepository.getUserTimezone).toHaveBeenCalledExactlyOnceWith(7);
    });
});

describe("historical civil-day boundaries", () => {
    it("closes the issue's NY to LA evening in LA, including entries after NY midnight", () => {
        const clock = timeline("America/New_York", "America/Los_Angeles", "2026-11-10T02:00Z");
        expect(clock.bounds("2026-11-09")).toEqual({ dayStart: seconds("2026-11-09T05:00Z"), nextDayStart: seconds("2026-11-10T08:00Z") });
        expect(clock.dateAt(seconds("2026-11-10T07:30Z"), true)).toBe("2026-11-09");
    });

    it("resolves changes near local midnight east of UTC", () => {
        const clock = timeline("Asia/Tokyo", "Asia/Shanghai", "2026-11-09T14:30Z");
        expect(clock.bounds("2026-11-09")).toEqual({ dayStart: seconds("2026-11-08T15:00Z"), nextDayStart: seconds("2026-11-09T16:00Z") });
    });

    it.each([
        ["2026-03-08", 23], ["2026-11-01", 25],
    ])("handles a %s DST day (%sh)", (date, hours) => {
        const bounds = new TimezoneTimeline([], "America/New_York").bounds(date);
        expect(bounds.nextDayStart - bounds.dayStart).toBe(hours * 3600);
    });

    it("uses the first valid time for a DST midnight gap", () => {
        const clock = new TimezoneTimeline([], "America/Santiago");
        expect(clock.boundary("2026-09-06")).toBe(seconds("2026-09-06T04:00Z"));
        expect(clock.bounds("2026-09-06").nextDayStart - clock.boundary("2026-09-06")).toBe(23 * 3600);
    });

    it("uses the earlier of two valid midnights after a westward move", () => {
        const clock = timeline("Asia/Tokyo", "America/Los_Angeles", "2026-11-09T20:00Z");
        expect(clock.boundary("2026-11-10")).toBe(seconds("2026-11-09T15:00Z"));
        expect(clock.bounds("2026-11-10").nextDayStart - clock.boundary("2026-11-10")).toBe(41 * 3600);
        // The clock repeats Nov 9; its entries stay in the already-open Nov 10.
        expect(clock.dateAt(seconds("2026-11-10T01:00Z"), true)).toBe("2026-11-10");
    });

    it("uses the jump instant if an eastward move skips midnight", () => {
        const clock = timeline("America/Los_Angeles", "Asia/Tokyo", "2026-11-09T20:00Z");
        expect(clock.boundary("2026-11-10")).toBe(seconds("2026-11-09T20:00Z"));
        expect(clock.bounds("2026-11-10").nextDayStart - clock.boundary("2026-11-10")).toBe(19 * 3600);
        expect(clock.bounds("2026-11-09").nextDayStart - clock.boundary("2026-11-09")).toBe(12 * 3600);
    });

    it("lets a date-line jump skip a whole reporting day without reversing a boundary", () => {
        const clock = timeline("Pacific/Pago_Pago", "Pacific/Kiritimati", "2026-11-10T10:30Z");
        expect(clock.bounds("2026-11-10")).toEqual({ dayStart: seconds("2026-11-10T10:30Z"), nextDayStart: seconds("2026-11-10T10:30Z") });
        expect(clock.dateAt(seconds("2026-11-10T10:30Z"))).toBe("2026-11-11");
        expect(clock.dateAt(seconds("2026-11-10T10:30Z"), true)).toBe("2026-11-09");
    });

    it.each([
        ["America/New_York", "America/Los_Angeles", "2026-11-10T05:00Z", "2026-11-10T08:00Z"],
        ["America/Los_Angeles", "Asia/Tokyo", "2026-11-09T15:00Z", "2026-11-09T15:00Z"],
    ])("applies the new zone at an exact midnight change %s -> %s", (before, after, at, boundary) => {
        const clock = timeline(before, after, at);
        expect(clock.zoneAt(seconds(at))).toBe(after);
        expect(clock.boundary("2026-11-10")).toBe(seconds(boundary));
    });

    it("makes the final same-second change authoritative", () => {
        const clock = new TimezoneTimeline([
            { ChangedAt: 0, Zone: "UTC" },
            { ChangedAt: seconds("2026-11-10T00:00Z"), Zone: "Asia/Tokyo" },
            { ChangedAt: seconds("2026-11-10T00:00Z"), Zone: "America/Los_Angeles" },
        ], "UTC");
        expect(clock.boundary("2026-11-10")).toBe(seconds("2026-11-10T08:00Z"));
    });

    it("exhausts hourly moves both ways across DST/date-line zones: monotone and shared, with matching inverses", () => {
        const zones = ["America/New_York", "Asia/Tokyo", "Pacific/Kiritimati", "Pacific/Pago_Pago"];
        for (const before of zones) for (const after of zones) for (let hour = 0; hour < 48; hour++) {
            const at = DateTime.fromISO("2026-11-01T00:00Z").plus({ hours: hour }).toISO()!;
            const clock = timeline(before, after, at);
            for (const date of ["2026-10-31", "2026-11-01", "2026-11-02", "2026-11-03"]) {
                const { dayStart, nextDayStart } = clock.bounds(date);
                expect(nextDayStart).toBeGreaterThanOrEqual(dayStart);
                expect(nextDayStart).toBe(clock.bounds(nextCalendarDate(date)).dayStart);
                if (dayStart < nextDayStart) {
                    expect(clock.dateAt(nextDayStart, true)).toBe(date);
                    expect(clock.dateAt(dayStart)).toBe(date);
                    expect(clock.dateAt((dayStart + nextDayStart) / 2, true)).toBe(date);
                }
            }
        }
    });
});
