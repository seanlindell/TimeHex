import { type TimezoneTimeline, nextCalendarDate } from "./timezoneTimeline";

export type CacheInterval = { start: number; end: number };

/** Conservative union for start/end/split attribution, using historical boundaries. */
export function affectedCacheDates(timeline: TimezoneTimeline, intervals: readonly CacheInterval[]): string[] {
    const dates = new Set<string>();
    for (const { start, end } of intervals) {
        if (!Number.isFinite(start) || !Number.isFinite(end) || start > end) throw new Error("Invalid cache interval");
        const last = timeline.dateAt(end);
        for (let date = timeline.dateAt(start, true); date <= last; date = nextCalendarDate(date)) dates.add(date);
    }
    return [...dates].sort();
}
