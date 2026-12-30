import { DateTime } from "luxon";

export interface TimezoneChange {
    ChangedAt: number;
    Zone: string;
}

export interface DayBounds {
    dayStart: number;
    nextDayStart: number;
}

export function nextCalendarDate(date: string): string {
    return DateTime.fromISO(date, { zone: "utc" }).plus({ days: 1 }).toISODate()!;
}

/**
 * A request-local snapshot of the account's civil clock.
 *
 * B(D) is the FIRST instant that clock reaches date D or later. Within each
 * [change, nextChange) period this is local midnight, clamped to the change
 * instant when a forward jump skips midnight. At exactly a change the NEW zone
 * applies. Multiple valid midnights use the first; skipped dates may have equal
 * boundaries. This is monotone by construction (reaching D+1 implies reaching
 * D), so [B(D), B(D+1)) partitions time without gaps or overlaps, even across
 * the date line. First-crossing also preserves causality: later zone changes
 * cannot move already-crossed boundaries. Last-crossing would also partition
 * time, but would rewrite closed days. End-time entry queries use (B(D), B(D+1)] instead.
 *
 * The cost of first-crossing: a westward move that repeats a date (Tokyo to
 * Los Angeles on the evening of the 10th) has already crossed into the 11th,
 * so reports file new time under the 11th until the new clock reaches it,
 * about 17 hours there and up to a day for the widest pair of zones. The
 * server's today views follow this rule too; the client's "today" label and
 * links still use the settings zone meanwhile (#271).
 *
 * Before recorded history we extend its initial zone backwards, so current
 * settings cannot rewrite the account's initial days. With no history we use
 * settings. Never mutate or share this object across requests.
 */
export class TimezoneTimeline {
    private readonly changes: TimezoneChange[];
    private readonly initialZone: string;
    private readonly boundaries = new Map<string, number>();

    constructor(history: readonly TimezoneChange[], fallbackZone: string) {
        // Stable ordering: the repository supplies id order for equal timestamps.
        this.changes = [...history].sort((a, b) => a.ChangedAt - b.ChangedAt);
        this.initialZone = this.changes[0]?.Zone ?? fallbackZone;
    }

    zoneAt(timestamp: number): string {
        return this.changes[this.firstChangeAfter(timestamp) - 1]?.Zone ?? this.initialZone;
    }

    /** Every zone with the moment it began, oldest first. The first also covers all time before it. */
    zones(): readonly TimezoneChange[] {
        return this.changes.length > 0 ? this.changes : [{ ChangedAt: 0, Zone: this.initialZone }];
    }

    private firstChangeAfter(timestamp: number): number {
        let lo = 0;
        let hi = this.changes.length;
        while (lo < hi) {
            const mid = Math.floor((lo + hi) / 2);
            if (this.changes[mid]!.ChangedAt <= timestamp) lo = mid + 1;
            else hi = mid;
        }
        return lo;
    }

    nextChangeAfter(timestamp: number): number {
        return this.changes[this.firstChangeAfter(timestamp)]?.ChangedAt ?? Infinity;
    }

    boundary(date: string): number {
        const cached = this.boundaries.get(date);
        if (cached !== undefined) return cached;

        // No IANA midnight for D can precede UTC D minus 26 hours.
        const earliest = DateTime.fromISO(date, { zone: "utc" }).toSeconds() - 26 * 3600;
        const first = this.firstChangeAfter(earliest);
        let start = this.changes[first - 1]?.ChangedAt ?? -Infinity;
        let zone = this.changes[first - 1]?.Zone ?? this.initialZone;
        for (let i = first; i <= this.changes.length; i++) {
            const change = this.changes[i];
            const end = change?.ChangedAt ?? Infinity;
            // A repeated midnight can fall on either side of a zone change.
            // If this period starts before the date on its own clock, only
            // an in-period midnight counts.
            const midnight = DateTime.fromISO(date, { zone }).startOf("day");
            if (!midnight.isValid) throw new Error(`Invalid reporting date or timezone: ${date}, ${zone}`);
            const midnights = midnight.getPossibleOffsets().map((time) => time.toSeconds());
            const startsOnOrAfterDate = Math.min(...midnights) < start
                && DateTime.fromSeconds(start, { zone }).toISODate()! >= date;
            const candidate = startsOnOrAfterDate ? start : Math.min(...midnights.filter((time) => time >= start));
            if (candidate < end) {
                this.boundaries.set(date, candidate);
                return candidate;
            }
            start = end;
            zone = change!.Zone;
        }
        throw new Error("Unreachable timezone boundary");
    }

    bounds(date: string): DayBounds {
        return { dayStart: this.boundary(date), nextDayStart: this.boundary(nextCalendarDate(date)) };
    }

    /** Inverse of the boundaries, including repeated/skipped dates after travel. */
    dateAt(timestamp: number, entryEnd = false): string {
        // All IANA offsets fit inside +/- 24h. Walk calendar labels, not zoned
        // instants: a skipped civil date still needs its position in a range.
        let day = DateTime.fromSeconds(timestamp, { zone: "utc" }).minus({ days: 2 }).startOf("day");
        while (entryEnd ? this.boundary(nextCalendarDate(day.toISODate()!)) < timestamp
            : this.boundary(nextCalendarDate(day.toISODate()!)) <= timestamp) {
            day = day.plus({ days: 1 });
        }
        return day.toISODate()!;
    }
}
