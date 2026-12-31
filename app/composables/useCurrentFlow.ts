import { useTimerReads, type TimerReads } from "~/composables/useTimerRefusal";
import { getInitialSsrCachedData } from "~/utils/ssrCachedData";
import type { CurrentFlowView } from "~~/shared/types/view/CurrentFlowView";

/** Shared `useFetch` key so the header, timer widget and forgotten-timer guard share one read. */
export const CURRENT_FLOW_KEY = "current-flow";

/** Background 30-second polls skip when a successful timer read started within this window. */
const POLL_SKIP_MS = 5_000;

interface CurrentFlowState {
	timer: TimerReads;
	fetchRead: number;
	inFlight: boolean;
	pendingStartAt: number;
	lastSuccessStartedAt: number;
	logoutWatched: boolean;
}

// Scoped per NuxtApp (one per SSR request, one per browser session) so server
// requests never share timer state across users.
const states = new WeakMap<object, CurrentFlowState>();

function stateFor(nuxtApp: object): CurrentFlowState {
	let state = states.get(nuxtApp);
	if (state == null) {
		state = {
			timer: useTimerReads(),
			fetchRead: 0,
			inFlight: false,
			pendingStartAt: 0,
			lastSuccessStartedAt: Number.NEGATIVE_INFINITY,
			logoutWatched: false,
		};
		states.set(nuxtApp, state);
	}
	return state;
}

/**
 * The signed-in account's running timer, shared across the header, the
 * dashboard timer widget, and `ForgottenTimerGuard`.
 *
 * - Keeps `dedupe: "cancel"` as the default so `refreshNuxtData()` after a
 *   timer write cancels any stale in-flight poll instead of adopting its answer.
 * - Defers only when an initial setup read is already in flight or on 30-second
 *   background `poll()` calls.
 * - Shares one monotonic `TimerReads` store per NuxtApp so reads from any
 *   instance and refusal checks stay strictly ordered.
 */
export async function useCurrentFlow() {
	const nuxtApp = useNuxtApp();
	const state = stateFor(nuxtApp);
	const { loggedIn } = useUserSession();

	if (!import.meta.server && !state.logoutWatched) {
		state.logoutWatched = true;
		watch(loggedIn, (isLoggedIn) => {
			if (isLoggedIn) return;
			// Advance counters monotonically without resetting to 0 so an
			// in-flight read from the old account can never be adopted by the
			// next account that signs in.
			state.timer.reset();
			state.lastSuccessStartedAt = Number.NEGATIVE_INFINITY;
			clearNuxtData(CURRENT_FLOW_KEY);
		});
	}

	const pendingFetch = useFetch<CurrentFlowView>("/api/flow/current", {
		key: CURRENT_FLOW_KEY,
		dedupe: state.inFlight ? "defer" : "cancel",
		getCachedData: getInitialSsrCachedData,
		onRequest() {
			state.inFlight = true;
			state.fetchRead = state.timer.begin();
			if (!import.meta.server) state.pendingStartAt = performance.now();
		},
		onResponse({ response }) {
			state.inFlight = false;
			if (!import.meta.server && response.ok) {
				state.lastSuccessStartedAt = state.pendingStartAt;
			}
		},
		onRequestError() {
			state.inFlight = false;
		},
		onResponseError() {
			state.inFlight = false;
		},
	});

	// Register synchronously before awaiting so Vue attaches this watcher to
	// the caller's component effect scope and disposes it on unmount.
	watch(pendingFetch.data, (view) => {
		if (view != null) state.timer.adopt(view, state.fetchRead);
	}, { immediate: true });

	const fetchResult = await pendingFetch;

	/**
	 * Background 30-second poll: skips when another component already started a
	 * successful read within the last few seconds, and joins any in-flight read.
	 * Interactive refreshes (`visibilitychange`, dialog checks, post-write
	 * refreshes) should call `refresh({ dedupe: "cancel" })` instead.
	 */
	async function poll(): Promise<void> {
		if (!import.meta.server && performance.now() - state.lastSuccessStartedAt < POLL_SKIP_MS) {
			return;
		}
		await fetchResult.refresh({ dedupe: "defer" });
	}

	return {
		...fetchResult,
		/** The last confirmed timer view, never cleared by a failed poll. */
		shown: state.timer.shown,
		/** Shared read-ordering store for refusal checks (`useTimerRefusal`). */
		timer: state.timer,
		poll,
	};
}
