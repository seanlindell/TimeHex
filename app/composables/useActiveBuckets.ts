import { getInitialSsrCachedData } from "~/utils/ssrCachedData";
import type { Bucket } from "~~/shared/types/service/Bucket";

/** Shared `useFetch` key so the header, entry list and widgets reuse one bucket list. */
export const ACTIVE_BUCKETS_KEY = "active-buckets";

const inFlightApps = new WeakSet<object>();
const logoutWatchedApps = new WeakSet<object>();

export function useActiveBuckets() {
	const nuxtApp = useNuxtApp();
	const { loggedIn } = useUserSession();

	if (!import.meta.server && !logoutWatchedApps.has(nuxtApp)) {
		logoutWatchedApps.add(nuxtApp);
		watch(loggedIn, (isLoggedIn) => {
			if (!isLoggedIn) clearNuxtData(ACTIVE_BUCKETS_KEY);
		});
	}

	return useFetch<Bucket[]>("/api/bucket/all", {
		key: ACTIVE_BUCKETS_KEY,
		dedupe: inFlightApps.has(nuxtApp) ? "defer" : "cancel",
		getCachedData: getInitialSsrCachedData,
		onRequest() {
			inFlightApps.add(nuxtApp);
		},
		onResponse() {
			inFlightApps.delete(nuxtApp);
		},
		onRequestError() {
			inFlightApps.delete(nuxtApp);
		},
		onResponseError() {
			inFlightApps.delete(nuxtApp);
		},
	});
}
