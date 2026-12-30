import type { TagCatalogRead } from "~/composables/useTimerRefusal";
import { getInitialSsrCachedData } from "~/utils/ssrCachedData";
import type { Tag } from "~~/shared/types/service/Tag";

/** Shared `useFetch` key so the header, timer widget and day page reuse one tag list. */
export const TAG_CATALOG_KEY = "tag-catalog";

interface TagCatalogState {
	inFlight: boolean;
	requestedAt: number;
	tagRead: ShallowRef<TagCatalogRead | null>;
	logoutWatched: boolean;
}

const states = new WeakMap<object, TagCatalogState>();

function stateFor(nuxtApp: object): TagCatalogState {
	let state = states.get(nuxtApp);
	if (state == null) {
		state = {
			inFlight: false,
			requestedAt: 0,
			tagRead: shallowRef<TagCatalogRead | null>(null),
			logoutWatched: false,
		};
		states.set(nuxtApp, state);
	}
	return state;
}

export function useTagCatalog() {
	const nuxtApp = useNuxtApp();
	const state = stateFor(nuxtApp);
	const { loggedIn } = useUserSession();

	if (!import.meta.server && !state.logoutWatched) {
		state.logoutWatched = true;
		watch(loggedIn, (isLoggedIn) => {
			if (isLoggedIn) return;
			state.tagRead.value = null;
			clearNuxtData(TAG_CATALOG_KEY);
		});
	}

	const result = useFetch<Tag[]>("/api/tag/all", {
		key: TAG_CATALOG_KEY,
		dedupe: state.inFlight ? "defer" : "cancel",
		getCachedData: getInitialSsrCachedData,
		onRequest() {
			state.inFlight = true;
			state.requestedAt = performance.now();
		},
		onResponse() {
			state.inFlight = false;
		},
		onRequestError() {
			state.inFlight = false;
		},
		onResponseError() {
			state.inFlight = false;
		},
	});

	watch(result.data, (tags) => {
		if (tags != null) state.tagRead.value = { tags, requestedAt: state.requestedAt };
	}, { immediate: true });

	return {
		data: result.data,
		pending: result.pending,
		status: result.status,
		error: result.error,
		refresh: result.refresh,
		execute: result.execute,
		clear: result.clear,
		tagRead: state.tagRead,
	};
}
