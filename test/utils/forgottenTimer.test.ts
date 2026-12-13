import { describe, it, expect } from "vitest";
import { DateTime } from "luxon";
import { shouldRemind, nextReminder, suggestedStop, laterReading, serverSecondsAt } from "~~/shared/utils/forgottenTimer";

describe("forgotten timer triggers", () => {
    const start = DateTime.fromISO("2026-11-01T23:30", { zone: "America/New_York" }).toSeconds();
    it("triggers at threshold or account midnight, with off disabling both", () => {
        expect(shouldRemind(start, start + 60, 4, "America/New_York")).toBe(false);
        expect(shouldRemind(start, start + 1800, 4, "America/New_York")).toBe(true);
        expect(shouldRemind(start, start + 1800, 4, "UTC")).toBe(false);
        expect(shouldRemind(start, start + 14400, 4, "UTC")).toBe(true);
        expect(shouldRemind(start, start + 14400, 0, "America/New_York")).toBe(false);
    });
    it("snoozes midnight until the next threshold multiple, then triggers", () => {
        const until = nextReminder(start, start + 1800, 4);
        expect(until).toBe(start + 14400);
        expect(shouldRemind(start, start + 3600, 4, "America/New_York", until)).toBe(false);
        expect(shouldRemind(start, until, 4, "America/New_York", until)).toBe(true);
        expect(nextReminder(start, until, 4)).toBe(start + 28800);
    });
    it("suggests only a valid earlier observation, otherwise one interval", () => {
        expect(suggestedStop(start, start + 36000, 4, start + 7000).endTime).toBe(start + 7000);
        for (const lastSeen of [undefined, start - 1, start + 40000]) {
            expect(suggestedStop(start, start + 36000, 4, lastSeen).endTime).toBe(start + 14400);
        }
        expect(suggestedStop(start, start + 1800, 4).endTime).toBe(start + 1800);
    });
});

describe("the server clock estimate (REC-2)", () => {
    it("advances a reading by monotonic time, whatever the device clock says", () => {
        expect(serverSecondsAt({ serverSeconds: 1000, readAt: 5000 }, 65_000)).toBe(1060);
    });
    it("takes the first reading, and a later one that moves the estimate forward", () => {
        const first = { serverSeconds: 1000, readAt: 0 };
        expect(laterReading(null, first)).toBe(first);
        // A sleep the monotonic clock didn't count: the server is further on.
        const afterSleep = { serverSeconds: 5000, readAt: 10_000 };
        expect(laterReading(first, afterSleep)).toBe(afterSleep);
    });
    it("drops a reading delivered late that would move the estimate backward", () => {
        const held = { serverSeconds: 1000, readAt: 0 };
        // Taken at server time 1003, delivered 8 s after `held` (estimate 1008).
        const late = { serverSeconds: 1003, readAt: 8000 };
        expect(laterReading(held, late)).toBe(held);
    });
});
