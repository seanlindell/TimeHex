import formatHoursMinutes from "./formatHoursMinutes";

/** A goal's bounds for one day, in seconds, as words: "at least 6h", "6h to 9h". Null when the day sets none. */
export function goalTarget(min: number | null, max: number | null): string | null {
	if (min && min === max) return `exactly ${formatHoursMinutes(min)}`;
	if (min && max) return `${formatHoursMinutes(min)} to ${formatHoursMinutes(max)}`;
	if (min) return `at least ${formatHoursMinutes(min)}`;
	if (max != null) return `at most ${formatHoursMinutes(max)}`;
	return null;
}
