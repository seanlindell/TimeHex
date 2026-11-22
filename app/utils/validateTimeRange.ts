import type { FormError } from "@nuxt/ui";

export const TIME_RANGE_ORDER_MESSAGE = "Start time must be before end time";

/**
 * Validates the start/end pair of a form whose times are Unix seconds, with
 * the field names `startTime` and `endTime`.
 *
 * Both times are required (a 0 counts as missing, as an unset field does). An
 * end before the start is rejected on both fields; equal times are accepted.
 * A range across midnight is just a later timestamp, so it needs no case of its
 * own.
 *
 * `requiredErrors` are the page's own required-field errors. Like a missing
 * time, any of them suppresses the ordering check, so the form only reports
 * the order once everything required is filled in. They come first in the
 * result's order of checks: times, then the page's own fields.
 */
export function validateTimeRange(
	state: { startTime?: number; endTime?: number },
	requiredErrors: FormError[] = [],
): FormError[] {
	const errors: FormError[] = [];
	const { startTime, endTime } = state;
	if (!startTime) errors.push({ name: "startTime", message: "Required" });
	if (!endTime) errors.push({ name: "endTime", message: "Required" });
	errors.push(...requiredErrors);
	if (!startTime || !endTime || errors.length > 0) return errors;

	if (startTime > endTime) {
		errors.push({ name: "startTime", message: TIME_RANGE_ORDER_MESSAGE });
		errors.push({ name: "endTime", message: TIME_RANGE_ORDER_MESSAGE });
	}
	return errors;
}

/**
 * `validateTimeRange` for an entry, which must also end after it starts:
 * `EntryService` refuses to create or edit one that ends where it starts, and
 * the form would otherwise send it and be refused with nothing to show.
 */
export function validateEntryTimeRange(
	state: { startTime?: number; endTime?: number },
	requiredErrors: FormError[] = [],
): FormError[] {
	const errors = validateTimeRange(state, requiredErrors);
	if (errors.length === 0 && state.startTime === state.endTime) {
		errors.push({ name: "startTime", message: TIME_RANGE_ORDER_MESSAGE }, { name: "endTime", message: TIME_RANGE_ORDER_MESSAGE });
	}
	return errors;
}
