import type { SettingsView } from "~~/shared/types/view/SettingsView";
import { DEFAULT_DAY_COMPLETION_STYLE, type DayCompletionStyle } from "~~/shared/utils/dayCompletionStyle";

/**
 * How this account wants a day's completion drawn on the month calendar.
 * Falls back to the default until the settings arrive, so a cell never
 * waits on it.
 */
export function useDayCompletionStyle() {
	const { data } = useFetch<SettingsView>("/api/user/settings", { key: "user-settings" });
	const style = computed<DayCompletionStyle>(() => data.value?.DayCompletionStyle ?? DEFAULT_DAY_COMPLETION_STYLE);
	/** Which day an entry that crosses midnight belongs to; the server's default until known. */
	const entryFillType = computed<SettingsView["EntryFillType"]>(() => data.value?.EntryFillType ?? "end_time");
	return { style, entryFillType };
}
