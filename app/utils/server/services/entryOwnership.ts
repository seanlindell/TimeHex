import type { Settings } from "~~/shared/types/repository/Settings";
import type { TimezoneTimeline } from "./timezoneTimeline";

/**
 * Which day an entry counts towards: the account's "Entry Day Ownership"
 * setting (`settings.entry_fill_type`). This module is the one place that
 * applies it. Every read that files entries under days or date ranges — the
 * today list, the day composite, goal percentages and the day records cached
 * from them, the bucket totals report and the summary list — fetches the
 * entries overlapping its range and passes them through `ownedPart`, so no two
 * screens can disagree about where an entry crossing midnight belongs.
 *
 * A range is `[start, end)`: a day is `[dayStart, nextDayStart)` and midnight
 * belongs to the day it opens. Then:
 *
 * - **`end_time`** (the default) — the whole entry belongs to the range its
 *   end falls in, taken as `(start, end]`: an entry ending exactly at midnight
 *   finished in the day that just closed.
 * - **`start_time`** — the whole entry belongs to the range its start falls
 *   in, `[start, end)`: an entry starting exactly at midnight is the new day's.
 * - **`split_time`** — each range owns the part of the entry inside it, so an
 *   entry from 23:00 to 01:00 is one hour on each day.
 *
 * In every mode consecutive ranges tile the timeline, so each second of an
 * entry is counted exactly once across them. Entries always satisfy
 * `start_time < end_time` (a check constraint), so every owned candidate
 * overlaps its range: `getEntriesWithBucketOverlappingRange` returns a
 * superset of what any mode owns.
 */
export type EntryFillType = Settings["entry_fill_type"];

export interface OwnershipRange {
    /** First instant of the range, inclusive. */
    start: number;
    /** First instant after the range, exclusive. */
    end: number;
}

type Timed = { start_time: number; end_time: number };

/** The account's setting, or the column's default when there is no settings row. */
export function entryFillTypeOf(settings: Pick<Settings, "entry_fill_type"> | null | undefined): EntryFillType {
    return settings?.entry_fill_type ?? "end_time";
}

/**
 * The part of `entry` that `range` owns, or null when it owns none of it.
 * Under `end_time` and `start_time` that is the entry itself, unchanged;
 * under `split_time` it is a copy clamped to the range (the entry itself when
 * it lies wholly inside).
 */
export function ownedPart<T extends Timed>(entry: T, range: OwnershipRange, fillType: EntryFillType): T | null {
    switch (fillType) {
        case "start_time":
            return entry.start_time >= range.start && entry.start_time < range.end ? entry : null;
        case "split_time": {
            const start = Math.max(entry.start_time, range.start);
            const end = Math.min(entry.end_time, range.end);
            if (!(start < end)) return null;
            return start === entry.start_time && end === entry.end_time ? entry : { ...entry, start_time: start, end_time: end };
        }
        case "end_time":
        default:
            return entry.end_time > range.start && entry.end_time <= range.end ? entry : null;
    }
}

/**
 * `ownedPart` over a list, keeping each owned entry alongside its part and
 * dropping what the range does not own. Keeps the order. For a list a client
 * may edit from, which has to show the stored times next to the counted ones.
 */
export function ownedParts<T extends Timed>(entries: readonly T[], range: OwnershipRange, fillType: EntryFillType): { entry: T; part: T }[] {
    const owned: { entry: T; part: T }[] = [];
    for (const entry of entries) {
        const part = ownedPart(entry, range, fillType);
        if (part != null) owned.push({ entry, part });
    }
    return owned;
}

/** The owned parts alone, for totals and scores. */
export function ownedEntries<T extends Timed>(entries: readonly T[], range: OwnershipRange, fillType: EntryFillType): T[] {
    return ownedParts(entries, range, fillType).map(({ part }) => part);
}

/** Seconds of `entry` that `range` owns. */
export function ownedSeconds(entry: Timed, range: OwnershipRange, fillType: EntryFillType): number {
    const part = ownedPart(entry, range, fillType);
    return part == null ? 0 : part.end_time - part.start_time;
}

/**
 * The first calendar date that owns any part of the account's entries, given
 * the earliest `start_time` and the earliest `end_time` it has logged (which
 * may belong to different entries). Days before it have nothing to report.
 * `timeline.dateAt` returns the date whose `[B(D), B(D+1))` holds an instant;
 * with `entryEnd` it returns the date whose `(B(D), B(D+1)]` does, which is
 * the end-time rule above.
 */
export function firstOwnedDate(
    timeline: TimezoneTimeline,
    first: { start: number; end: number },
    fillType: EntryFillType,
): string {
    return fillType === "end_time"
        ? timeline.dateAt(first.end, true)
        // Under split_time the day holding the first start owns a positive
        // part of that entry, since every entry ends after it starts.
        : timeline.dateAt(first.start);
}

/** A running timer, reduced to what counting it needs. */
type RunningFlow = { time_bucket_id: number; start_time: number };

/** A span of time on a bucket, the shape every goal sum reads. */
export type CountedEntry = { time_bucket_id: number | null; start_time: number; end_time: number };

/**
 * The running timer as the entry it becomes if it is stopped at `now`, or
 * null when there is none or it has not started yet (a start backdated into
 * the future is refused, but a clock can step back).
 */
export function runningFlowEntry(flow: RunningFlow | null | undefined, now: number): CountedEntry | null {
    if (flow == null || !(now > flow.start_time)) return null;
    return { time_bucket_id: flow.time_bucket_id, start_time: flow.start_time, end_time: now };
}

/**
 * What `range` counts of the running timer: while the range is open (holds
 * `now`), the part of `runningFlowEntry` it would own once banked, under the
 * same rule as every stored entry, so stopping the timer moves no number
 * (#290). A range that has closed or not begun counts none of it. That keeps
 * a still-growing number out of the day-record cache, which stores closed
 * days only; the timer's own transitions clear the days its entry lands on.
 *
 * Every read of "progress including the running timer" goes through here:
 * the day percentage and its goal statuses (the Goal Progress ring, the
 * Goals widget, the day page, the calendar's today cell), the completion
 * chart, `goal/progress` and the What next ranking.
 */
export function ownedRunningFlow(
    flow: RunningFlow | null | undefined,
    range: OwnershipRange,
    fillType: EntryFillType,
    now: number,
): CountedEntry | null {
    if (!(range.start <= now && now < range.end)) return null;
    const entry = runningFlowEntry(flow, now);
    return entry == null ? null : ownedPart(entry, range, fillType);
}
