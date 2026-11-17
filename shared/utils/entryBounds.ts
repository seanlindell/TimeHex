/**
 * The interval an entry may cover. Every entry write recomputes the cached day
 * record of each day it touches, inside the request, so an unbounded interval
 * is an unbounded amount of work: one entry from 1970 to 2100 used to force
 * about 47,000 recomputes (hackathon security review S4). The server enforces
 * these (`EntryService`, `FlowService`); the entry form checks the same
 * function so a refusal shows before the round trip.
 *
 * All times are Unix seconds, like every entry and flow timestamp.
 */

/** 2000-01-01T00:00:00Z: nothing earlier is a plausible tracked entry. */
export const EARLIEST_ENTRY_TIME = 946_684_800;

/** The longest one entry may be: 31 days, a long forgotten timer. */
export const MAX_ENTRY_DURATION_SECONDS = 31 * 24 * 60 * 60;

/** How far past now an entry may end: 7 days, for whoever logs ahead. */
export const MAX_ENTRY_END_AHEAD_SECONDS = 7 * 24 * 60 * 60;

/**
 * Why `[start, end)` cannot be stored as an entry, or null when it can.
 * Takes `unknown` because the values come from a request body.
 */
export function entryIntervalProblem(start: unknown, end: unknown, nowSeconds: number): string | null {
	if (typeof start !== "number" || typeof end !== "number" || !Number.isFinite(start) || !Number.isFinite(end)) {
		return "Start and end must be timestamps";
	}
	if (!(start < end)) return "Start time must be before end time";
	if (start < EARLIEST_ENTRY_TIME) return "Entries cannot start before the year 2000";
	if (end > nowSeconds + MAX_ENTRY_END_AHEAD_SECONDS) return "Entries cannot end more than 7 days from now";
	if (end - start > MAX_ENTRY_DURATION_SECONDS) return "An entry cannot be longer than 31 days";
	return null;
}

/**
 * Whether a running flow may start at `start`: no earlier than an entry may
 * start, and no longer ago than an entry may last, since stopping the flow
 * banks it as an entry.
 */
export function isFlowStartAllowed(start: number, nowSeconds: number): boolean {
	return Number.isFinite(start) && start >= EARLIEST_ENTRY_TIME && nowSeconds - start <= MAX_ENTRY_DURATION_SECONDS;
}
