/**
 * How many minutes "What next?" simulates, and how a request's `minutes`
 * query value is read. Shared so the dashboard widget, the timer dialog and
 * the endpoint agree on the default and the bounds.
 */

/** The window simulated when a request names none. */
export const WHAT_NEXT_DEFAULT_MINUTES = 30;

/** The shortest window a request may ask for. */
export const WHAT_NEXT_MIN_MINUTES = 1;

/** The longest window a request may ask for: twelve hours. */
export const WHAT_NEXT_MAX_MINUTES = 720;

/**
 * The window a request asked for, in whole minutes. A missing or unreadable
 * value (not a whole number) is the default; a whole number outside the bounds
 * is clamped into them. The response states the window it used, so a client
 * can always tell.
 */
export function parseWhatNextMinutes(raw: unknown): number {
	const value = typeof raw === "number" ? raw : typeof raw === "string" && /^\s*-?\d+\s*$/.test(raw) ? Number(raw) : Number.NaN;

	if (!Number.isSafeInteger(value)) return WHAT_NEXT_DEFAULT_MINUTES;

	return Math.min(WHAT_NEXT_MAX_MINUTES, Math.max(WHAT_NEXT_MIN_MINUTES, value));
}
