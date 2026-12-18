import { DateTime } from "luxon";

/**
 * Whether a value is a real AD calendar date in the API's YYYY-MM-DD format.
 * Excludes year 0000: Luxon accepts ISO year 0 (1 BC), but PostgreSQL's `date`
 * type has no year zero and throws `date/time field value out of range`.
 */
export default function isIsoDate(value: unknown): value is string {
	return typeof value === "string" && /^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value) && DateTime.fromISO(value).isValid;
}
