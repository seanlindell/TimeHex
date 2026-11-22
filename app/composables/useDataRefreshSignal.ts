/**
 * A number that goes up each time `refreshNuxtData()` refreshes everything,
 * for a loader that is not `useFetch` or `useAsyncData` (an `asyncComputed`,
 * a fetch on a watcher) and so would otherwise keep what it loaded before a
 * write made over the page: the header timer, or Quick entry logging time
 * into the month on screen. Read it inside the loader to rerun it.
 */
export function useDataRefreshSignal(): Readonly<Ref<number>> {
	const signal = ref(0);
	const off = useNuxtApp().hook("app:data:refresh", (keys) => {
		if (keys == null) signal.value++;
	});
	onScopeDispose(off);
	return readonly(signal);
}
