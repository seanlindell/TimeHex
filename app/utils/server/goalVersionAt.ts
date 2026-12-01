import type { GoalVersionPeriod } from "~~/shared/types/repository/GoalVersionPeriod";

/**
 * How far apart one version's end and the next version's start may be and
 * still count as one edit.
 *
 * An edit now closes the old version and opens the new one at the same second
 * (COR-7). Before that it read the clock twice inside one transaction, a few
 * milliseconds apart, so a version written then can start one second after its
 * predecessor ended. A goal deleted and another created that close together is
 * not something a person does through the forms.
 *
 * Migration 0028 links versions by the same rule; keep them in step.
 */
export const GOAL_VERSION_GAP_SECONDS = 1;

/**
 * The version of `goalId`'s goal that is active at `timestamp`, or null when
 * no version of it is, or when which one is cannot be told for certain.
 *
 * Editing a goal versions it: the old row's period is closed and a new row
 * opens at that instant, so a goal is a chain of rows whose periods meet end
 * to start. No column records the chain, so it is rebuilt from the periods,
 * and only where the evidence is unambiguous. Two versions are linked when
 *
 * - they have the same code (an edit that changes the code breaks the chain,
 *   which costs a redirect, never a wrong one),
 * - the second starts within `GOAL_VERSION_GAP_SECONDS` after the first ends,
 * - and each is the *only* such candidate for the other.
 *
 * A version whose period is empty (two edits inside one second) was never
 * active, so it is skipped rather than allowed to make its neighbours look
 * ambiguous.
 *
 * `goalId` itself wins whenever it was active at `timestamp`: a caller that
 * names the version that scored the day is never redirected.
 *
 * `periods` are all of one account's goal periods. A version is active at an
 * instant inside one of its periods, half-open `[start, end)`, the same rule
 * as `GoalRepository.getActiveGoalIdsAt`.
 */
export default function goalVersionAt(periods: readonly GoalVersionPeriod[], goalId: number, timestamp: number): number | null {
    const spans = new Map<number, { code: string; start: number; end: number | null; periods: GoalVersionPeriod[] }>();
    for (const period of periods) {
        const span = spans.get(period.time_goal_id);
        if (span == null) {
            spans.set(period.time_goal_id, { code: period.code, start: period.start_time, end: period.end_time, periods: [period] });
            continue;
        }
        span.start = Math.min(span.start, period.start_time);
        span.end = span.end == null || period.end_time == null ? null : Math.max(span.end, period.end_time);
        span.periods.push(period);
    }

    const isActive = (id: number) => spans.get(id)!.periods.some(
        (period) => period.start_time <= timestamp && (period.end_time == null || period.end_time > timestamp),
    );

    if (!spans.has(goalId)) return null;
    if (isActive(goalId)) return goalId;

    const live = [...spans].filter(([, span]) => span.end == null || span.end > span.start);

    /** The single version that continues `id` in `direction`, or null when there are none or several. */
    const candidate = (id: number, direction: "next" | "previous"): number | null => {
        const span = spans.get(id)!;
        const anchor = direction === "next" ? span.end : span.start;
        if (anchor == null) return null;

        const found = live.filter(([otherId, other]) => {
            if (otherId === id || other.code !== span.code) return false;
            const edge = direction === "next" ? other.start : other.end;
            if (edge == null) return false;
            const gap = direction === "next" ? edge - anchor : anchor - edge;
            return gap >= 0 && gap <= GOAL_VERSION_GAP_SECONDS;
        });

        return found.length === 1 ? found[0]![0] : null;
    };

    const linked = (id: number, direction: "next" | "previous"): number | null => {
        const other = candidate(id, direction);
        if (other == null) return null;
        return candidate(other, direction === "next" ? "previous" : "next") === id ? other : null;
    };

    for (const direction of ["previous", "next"] as const) {
        const seen = new Set<number>([goalId]);
        for (let current = linked(goalId, direction); current != null && !seen.has(current); current = linked(current, direction)) {
            if (isActive(current)) return current;
            seen.add(current);
        }
    }

    return null;
}
