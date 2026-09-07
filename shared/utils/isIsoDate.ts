import { DateTime } from "luxon";

/** Whether a value is a real calendar date in the API's YYYY-MM-DD format. */
export default function isIsoDate(value: unknown): value is string {
	return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && DateTime.fromISO(value).isValid;
}
