import type { CurrentFlowView } from "~~/shared/types/view/CurrentFlowView";

/**
 * How long after a page-wide refresh a timer change seen by a poll is taken to
 * be that refresh's own answer, rather than news that needs another one.
 */
const OWN_REFRESH_WINDOW_MS = 5000;

/**
 * Keeping an open page in step with changes made elsewhere: in another tab, on
 * the phone, in the iOS app (#292).
 *
 * The header's timer and the forgotten-timer banner each poll the timer, but
 * the rest of the page (today's entries, goal progress, bucket totals) loads
 * once and reruns only on a page-wide `refreshNuxtData()`, which this tab's own
 * writes trigger. `noteFlow` is told of every timer read; when the timer has
 * been started, stopped, switched or split since the last one (its id or start
 * changed), time has been banked somewhere and everything is refreshed.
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

	/** A page-wide refresh, unless one began just now (whose answers these are). */
	function refreshEverything(): void {
		if (performance.now() - lastFullRefresh.value < OWN_REFRESH_WINDOW_MS) return;
		void refreshNuxtData();
	}

	/** A successful read of the timer, from any component. */
	function noteFlow(view: CurrentFlowView | null | undefined): void {
		if (view == null) return;
		const generation = view.Id == null ? "none" : `${view.Id}:${view.StartTime}`;
		const previous = seen.value;
		seen.value = generation;
		if (previous !== undefined && previous !== generation) refreshEverything();
	}

	return { noteFlow, refreshEverything, lastFullRefresh };
}
