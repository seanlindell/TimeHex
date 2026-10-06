import type { dataGoalStatusType } from "~~/shared/types/dataGoalStatus.interface";
import type { dataTimeEntryType } from "~~/shared/types/dataTimeEntry.interface";

export type DayComposite = {
	entries: dataTimeEntryType[];
	goalStatuses: dataGoalStatusType[];
	dayPercentage: number;
};

/** Shared `useFetch` key, so the panel gauges and the mobile bar read one request. */
const TODAY_COMPOSITE_KEY = "today-composite";

/**
 * Today's composite — entries, goal statuses and the day percentage — for the
 * account's today (see useAccountTimezone). It is what the status panel's
 * gauges read on every page, and `refreshNuxtData()` after a timer change
 * refreshes it with everything else.
 */
export function useTodayComposite() {
	const { loggedIn } = useUserSession();
	const { todayDateString } = useAccountTimezone();
	const { watchFetchError } = useApi();

	const url = computed(() => `/api/composite/day?date=${todayDateString.value}`);

	const { data, refresh, error, status } = useFetch<DayComposite>(url, {
		key: TODAY_COMPOSITE_KEY,
		immediate: loggedIn.value,
		dedupe: "defer",
	});
	watchFetchError(error, "Couldn't load today's status");

	/** Seconds tracked today, from the entries the server grouped into today. */
	const trackedSeconds = computed(() => {
		let total = 0;
		for (const entry of data.value?.entries ?? []) total += entry.end_time - entry.start_time;
		return total;
	});

	const dayPercentage = computed(() => Math.max(0, Math.min(100, Math.floor(data.value?.dayPercentage ?? 0))));

	return { composite: data, trackedSeconds, dayPercentage, refresh, status };
}
