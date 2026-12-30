import type { SettingsView } from "~~/shared/types/view/SettingsView";

/** Shared `useFetch` key, so every caller reuses one request. */
const ACCOUNT_SETTINGS_KEY = "account-settings";

/**
 * The signed-in account's settings, read once for the whole page.
 *
 * The default layout's `ForgottenTimerGuard` always calls this for a signed-in
 * person, so the server puts the settings in the payload and the first paint
 * already follows them, and its poll picks up a change made in another tab or
 * on a phone.
 */
export function useAccountSettings() {
	const { user } = useUserSession();
	// `defer`, as in useAccountTimezone: several components ask at once.
	const { data, refresh } = useFetch<SettingsView | null>("/api/user/settings", {
		key: ACCOUNT_SETTINGS_KEY,
		dedupe: "defer",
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
