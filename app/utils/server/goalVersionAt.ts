import type { GoalPeriod } from "~~/shared/types/repository/GoalPeriod";

/**
 * How far apart one version's end and the next version's start may be and
 * still count as one edit.
 *
 * An edit now closes the old version and opens the new one at the same second
 * (COR-7). Before that it read the clock twice inside one transaction, so a
 * version written then can start a second or two after its predecessor ended.
 */
export const GOAL_VERSION_GAP_SECONDS = 5;

/**
 * The version of `goalId`'s goal that is active at `timestamp`, or null when
 * no version of it is.
 *
 * Editing a goal versions it: the old row's period is closed and a new row
 * opens at that instant, so a goal is a chain of rows whose periods meet end
 * to start. Nothing else links them (the code and the name can change in the
 * edit), so the chain is rebuilt from the periods: two versions belong
 * together when one ends where the other starts, within
 * `GOAL_VERSION_GAP_SECONDS`, and each is the other's nearest such neighbour.
 *
 * `periods` are all of the account's goal periods. A version is active at an
 * instant inside one of its periods, half-open `[start, end)`, the same rule
 * as `GoalRepository.getActiveGoalIdsAt`.
 */
export default function goalVersionAt(periods: readonly GoalPeriod[], goalId: number, timestamp: number): number | null {
    const spans = new Map<number, { start: number; end: number | null; periods: GoalPeriod[] }>();
    for (const period of periods) {
        const span = spans.get(period.time_goal_id);
        if (span == null) {
            spans.set(period.time_goal_id, { start: period.start_time, end: period.end_time, periods: [period] });
            continue;
        }
        span.start = Math.min(span.start, period.start_time);
        span.end = span.end == null || period.end_time == null ? null : Math.max(span.end, period.end_time);
        span.periods.push(period);
    }

    if (!spans.has(goalId)) return null;

    /** The version that starts nearest after `id` ends (or ends nearest before it starts), if unambiguous. */
    const neighbour = (id: number, direction: "next" | "previous"): number | null => {
        const span = spans.get(id)!;
        const anchor = direction === "next" ? span.end : span.start;
        if (anchor == null) return null;

        let best: number | null = null;
        let bestGap = Infinity;
        let tied = false;
        for (const [otherId, other] of spans) {
            if (otherId === id) continue;
            const edge = direction === "next" ? other.start : other.end;
            if (edge == null) continue;
            const gap = direction === "next" ? edge - anchor : anchor - edge;
            if (gap < 0 || gap > GOAL_VERSION_GAP_SECONDS) continue;
            if (gap < bestGap) {
                best = otherId;
                bestGap = gap;
                tied = false;
            } else if (gap === bestGap) {
                tied = true;
            }
        }
        return tied ? null : best;
    };

    const linked = (id: number, direction: "next" | "previous"): number | null => {
        const other = neighbour(id, direction);
        if (other == null) return null;
        return neighbour(other, direction === "next" ? "previous" : "next") === id ? other : null;
    };

    const chain = new Set<number>([goalId]);
    for (const direction of ["previous", "next"] as const) {
        let current = goalId;
        for (let next = linked(current, direction); next != null && !chain.has(next); next = linked(current, direction)) {
            chain.add(next);
            current = next;
        }
    }

    const active = [...chain].filter((id) => spans.get(id)!.periods.some(
        (period) => period.start_time <= timestamp && (period.end_time == null || period.end_time > timestamp),
    ));

    return active.length === 1 ? active[0]! : null;
}
