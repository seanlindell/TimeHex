import type { CurrentFlowView } from "~~/shared/types/view/CurrentFlowView";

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
 * A change this tab made itself is seen too, by the refresh its own write ran,
 * and refreshes the page once more. That costs one round of reads per timer
 * action here; telling the two apart by timing could drop a change made
 * elsewhere at the same moment, and the page would stay stale.
 *
 * `LiveDataRefresh` (in the default layout) adds the other two signals: a tab
 * coming back after a while, and the account's day changing under an open
 * page.
 */
export function useLiveRefresh() {
	// The timer generation last seen by any reader: `undefined` before the
	// first read, "none" when nothing runs.
	const seen = useState<string | undefined>("live-refresh-flow", () => undefined);

	/** A page-wide refresh. */
	function refreshEverything(): void {
		void refreshNuxtData();
	}

	/** A successful read of the timer, from any component. */
	function noteFlow(view: CurrentFlowView | null | undefined): void {
		if (view == null) return;
		// The bucket too: an Adjust elsewhere moves the running time to
		// another bucket's goals without changing the timer's id or start.
		const generation = view.Id == null ? "none" : `${view.Id}:${view.StartTime}:${view.TimeBucketId}`;
		const previous = seen.value;
		seen.value = generation;
		if (previous !== undefined && previous !== generation) refreshEverything();
	}

	return { noteFlow, refreshEverything };
}
