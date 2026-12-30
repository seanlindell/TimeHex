import { DEFAULT_DAY_COMPLETION_STYLE, type DayCompletionStyle } from "~~/shared/utils/dayCompletionStyle";

/**
 * How this account wants a day's completion drawn on the month calendar.
 * Falls back to the default until the settings arrive, so a cell never
 * waits on it.
 */
export function useDayCompletionStyle() {
	const { settings } = useAccountSettings();
	const style = computed<DayCompletionStyle>(() => settings.value?.DayCompletionStyle ?? DEFAULT_DAY_COMPLETION_STYLE);
	return { style };
}
