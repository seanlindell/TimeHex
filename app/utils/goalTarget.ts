import formatHoursMinutes from "./formatHoursMinutes";

/** A length of time that a narrow card doesn't break between its hours and its minutes. */
const length = (seconds: number) => formatHoursMinutes(seconds).replace(" ", "\u00a0");

/** A goal's bounds for one day, in seconds, as words: "at least 6h", "6h to 9h". Null when the day sets none. */
export function goalTarget(min: number | null, max: number | null): string | null {
	if (min && min === max) return `exactly ${length(min)}`;
	if (min && max) return `${length(min)} to ${length(max)}`;
	if (min) return `at least ${length(min)}`;
	if (max != null) return `at most ${length(max)}`;
	return null;
}
