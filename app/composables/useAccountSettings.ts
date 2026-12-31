import { getInitialSsrCachedData } from "~/utils/ssrCachedData";
import type { SettingsView } from "~~/shared/types/view/SettingsView";

/** Shared `useFetch` key, so every caller reuses one request. */
const ACCOUNT_SETTINGS_KEY = "account-settings";

const inFlightApps = new WeakSet<object>();
const logoutWatchedApps = new WeakSet<object>();

/**
 * The signed-in account's settings, read once for the whole page.
 *
 * The default layout's `ForgottenTimerGuard` always calls this for a signed-in
 * person, so the server puts the settings in the payload and the first paint
 * already follows them, and its poll picks up a change made in another tab or
 * on a phone.
 */
export function useAccountSettings() {
	const nuxtApp = useNuxtApp();
	const { loggedIn, user } = useUserSession();

	if (!import.meta.server && !logoutWatchedApps.has(nuxtApp)) {
		logoutWatchedApps.add(nuxtApp);
		watch(loggedIn, (isLoggedIn) => {
			if (!isLoggedIn) clearNuxtData(ACCOUNT_SETTINGS_KEY);
		});
	}

	const { data, refresh } = useFetch<SettingsView | null>("/api/user/settings", {
		key: ACCOUNT_SETTINGS_KEY,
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

	// Nuxt clears a fetch's data when a later read of it fails. How the page is
	// drawn must not change because one poll did, so the last answer is kept
	// for the account it was for. Browser only: a page is rendered on the
	// server once, and a copy there would only double the payload.
	const lastRead = useState<{ UserId: number; Settings: SettingsView } | null>("account-settings-last-read", () => null);
	if (!import.meta.server) {
		watch(data, (settings) => {
			if (settings != null && user.value != null) lastRead.value = { UserId: user.value.id, Settings: settings };
		}, { immediate: true });
	}
	const settings = computed(() => data.value
		?? (lastRead.value != null && lastRead.value.UserId === user.value?.id ? lastRead.value.Settings : null));

	return {
		/** The latest read: null until it answers, and after one that failed. */
		data,
		/** The last known settings: null only until the first answer. */
		settings,
		/** Reads them again. After changing them, pass `{ dedupe: "cancel" }`, so a read that began before the change is not taken for the answer. */
		refresh,
	};
}
