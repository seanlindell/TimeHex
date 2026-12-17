import type { CurrentFlowView } from "~~/shared/types/view/CurrentFlowView";

/**
 * How soon after a page-wide refresh begins a timer read is taken to be one of
 * that refresh's own requests: issued with the entries and totals it reloads,
 * so a change it shows is already on screen. A later read (the next poll) is
 * news even inside a few seconds of the refresh.
 */
const SAME_REFRESH_MS = 1000;

/**
 * Keeping an open page in step with changes made elsewhere: in another tab, on
 * the phone, in the iOS app (#292).
 *
 * The header's timer and the forgotten-timer banner each poll the timer, but
 * the rest of the page (today's entries, goal progress, bucket totals) loads
 * once and reruns only on a page-wide `refreshNuxtData()`, which this tab's own
 * writes trigger. `noteFlow` is told of every timer read; when the timer has
 * been started, stopped, switched or split since the last one (its id or start
 * changed), time has been banked somewhere, and when its bucket changed the
 * running time counts toward other goals: everything is refreshed.
 *
 * `LiveDataRefresh` (in the default layout) adds the other two signals: a tab
 * coming back after a while, and the account's day changing under an open
 * page.
 */
export function useLiveRefresh() {
	// The timer generation last seen by any reader: `undefined` before the
	// first read, "none" when nothing runs.
	const seen = useState<string | undefined>("live-refresh-flow", () => undefined);
	// When the last page-wide refresh began, on this tab's `performance` clock.
	const lastFullRefresh = useState<number>("live-refresh-last-full", () => -1e12);

	/** A page-wide refresh. */
	function refreshEverything(): void {
		void refreshNuxtData();
	}

	/**
	 * A successful read of the timer, from any component. `requestedAt` is
	 * when the read was sent (`performance.now()`); a read sent as part of a
	 * page-wide refresh brings no news the refresh is not already loading, so
	 * it does not start another. Without it, a change always refreshes.
	 */
	function noteFlow(view: CurrentFlowView | null | undefined, requestedAt?: number): void {
		if (view == null) return;
		// The bucket too: an Adjust elsewhere moves the running time to
		// another bucket's goals without changing the timer's id or start.
		const generation = view.Id == null ? "none" : `${view.Id}:${view.StartTime}:${view.TimeBucketId}`;
		const previous = seen.value;
		seen.value = generation;
		if (previous === undefined || previous === generation) return;
		const sinceRefresh = requestedAt == null ? Number.POSITIVE_INFINITY : requestedAt - lastFullRefresh.value;
		if (sinceRefresh >= 0 && sinceRefresh < SAME_REFRESH_MS) return;
		refreshEverything();
	}

	return { noteFlow, refreshEverything, lastFullRefresh };
}
