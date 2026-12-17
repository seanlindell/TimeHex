<template>
	<span class="hidden" aria-hidden="true" />
</template>

<script setup lang="ts">
import { useEventListener, useIntervalFn } from "@vueuse/core";

/**
 * Keeps an open page from going stale (#292). Renders nothing; mounted once,
 * in the default layout, for a signed-in account.
 *
 * - A tab that comes back after a while refreshes everything: the phone or
 *   the iOS app may have logged time, or stopped the timer, meanwhile.
 * - When the account's day changes under an open page (a laptop left open
 *   overnight, or across a month's end), "today" and "this month" move on, and
 *   everything is refreshed for the new period.
 * - Timer changes made elsewhere are caught by the timer's own polls, through
 *   `useLiveRefresh().noteFlow`.
 */

/** Hidden for at least this long, a tab refreshes everything on its return. */
const AWAY_LONG_ENOUGH_MS = 60_000;

const { refreshEverything, lastFullRefresh } = useLiveRefresh();
const { now, timezone, noteDayChange } = useAccountTimezone();

const off = useNuxtApp().hook("app:data:refresh", (keys) => {
	if (keys == null) lastFullRefresh.value = performance.now();
});
onScopeDispose(off);

let shownDay: string | null = null;
/** Moves the page on when the account's date is no longer the one it showed. */
function checkDay(): void {
	// Unknown until the zone loads; the device's day would be a guess.
	if (timezone.value == null) return;
	const today = now().toISODate();
	if (shownDay == null || today === shownDay) {
		shownDay = today;
		return;
	}
	shownDay = today;
	noteDayChange();
	refreshEverything();
}
onMounted(checkDay);
watch(timezone, checkDay);
useIntervalFn(checkDay, 60_000);

let hiddenAt: number | null = null;
useEventListener(() => (import.meta.client ? document : undefined), "visibilitychange", () => {
	if (document.hidden) {
		// The wall clock: a sleeping laptop may not advance `performance.now()`.
		hiddenAt = Date.now();
		return;
	}
	const away = hiddenAt == null ? 0 : Date.now() - hiddenAt;
	hiddenAt = null;
	const dayBefore = shownDay;
	checkDay();
	// A day change has just refreshed everything already.
	if (shownDay === dayBefore && away >= AWAY_LONG_ENOUGH_MS) refreshEverything();
});
</script>
