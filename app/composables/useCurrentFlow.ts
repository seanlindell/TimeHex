import type { CurrentFlowView } from "~~/shared/types/view/CurrentFlowView";

/** Shared `useFetch` key: the panel, the mobile bar and the quick-switch row all read one request. */
const CURRENT_FLOW_KEY = "current-flow";

/**
 * The running timer, shared by every instrument that shows it. One keyed fetch
 * per app load; `refreshNuxtData()` after a flow action refreshes it everywhere.
 */
export function useCurrentFlow() {
	const { watchFetchError } = useApi();

	const { data, refresh, error, status } = useFetch<CurrentFlowView>("/api/flow/current", {
		key: CURRENT_FLOW_KEY,
		dedupe: "defer",
	});
	watchFetchError(error, "Couldn't load current timer");

	const isRunning = computed(() => data.value?.Id != null);

	return { flow: data, isRunning, refresh, status };
}
