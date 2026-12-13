import { DateTime } from "luxon";

/** The reminder setting: 0 (off) or 1–24 whole hours. */
export function isForgottenTimerHours(value: unknown): value is number {
    return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 24;
}

/** Off disables both triggers. Snoozes are absolute instants, so midnight
 * doesn't re-trigger immediately after Keep going. Never add 24h for a day. */
export function shouldRemind(start: number, now: number, hours: number, zone: string, snoozedUntil = 0): boolean {
    if (hours <= 0 || now < snoozedUntil || now <= start) return false;
    return now - start >= hours * 3600
        || DateTime.fromSeconds(start, { zone }).toISODate() !== DateTime.fromSeconds(now, { zone }).toISODate();
}

export function nextReminder(start: number, now: number, hours: number): number {
    const interval = hours * 3600;
    return start + (Math.floor((now - start) / interval) + 1) * interval;
}

/** A suggestion only: prefer a prior observation over inventing a bucket habit.
 * Never use the current arrival as evidence that the whole absence was work. */
export function suggestedStop(start: number, now: number, hours: number, lastSeen?: number): { endTime: number; reason: string } {
    if (lastSeen != null && lastSeen > start && lastSeen <= now) {
        return { endTime: lastSeen, reason: "Suggested from the last activity this browser recorded for this timer." };
    }
    return {
        endTime: Math.min(now, start + Math.max(1, hours) * 3600),
        reason: "No earlier browser activity was recorded. Suggested one reminder interval after the timer started (capped at now); please check it.",
    };
}

/**
 * The server's time, `serverSeconds`, as of `readAt`: a `performance.now()`
 * value in milliseconds, which the device's clock being set or wrong doesn't
 * move.
 */
export type ServerClockReading = { serverSeconds: number; readAt: number };

/** The server's time in seconds at `performanceNow`, estimated from `reading`. */
export function serverSecondsAt(reading: ServerClockReading, performanceNow: number): number {
    return reading.serverSeconds + (performanceNow - reading.readAt) / 1000;
}

/**
 * The reading to keep when `sample` arrives. A sample whose answer was slow to
 * arrive is older than it looks, so one that would move the estimate already
 * held backward is dropped: a reply taken just before midnight and delivered
 * after it must not take an already-due reminder away. An estimate that has
 * fallen behind (a sleep that `performance.now()` did not count) moves forward.
 */
export function laterReading(held: ServerClockReading | null, sample: ServerClockReading): ServerClockReading {
    return held != null && serverSecondsAt(held, sample.readAt) > sample.serverSeconds ? held : sample;
}
