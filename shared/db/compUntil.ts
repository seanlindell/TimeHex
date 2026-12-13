import { DateTime } from "luxon";

/**
 * `pnpm billing:comp grant --until`, as epoch milliseconds: a calendar date
 * (`2027-06-01`, midnight UTC) or an instant with its offset
 * (`2027-06-01T12:00:00Z`, `2027-06-01T12:00:00+02:00`). Anything else throws.
 *
 * Strict where `Date.parse` is lenient (#289): it rolled `2027-02-30` over to
 * 2 March, read a time without an offset in the operator's own zone, and
 * accepted free text such as `foo 1`. The offset is bounded too (at most
 * ±14:59), because Luxon reads `+02:60` or `+25:00` as a valid shift. A comp's end date is the one thing an
 * operator types here, so a typo must stop the grant rather than move it.
 */
export function parseCompUntil(text: string): number {
	const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(text);
	const instant = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/i.test(text);
	if (!dateOnly && !instant) {
		throw new Error(`--until "${text}" is not a date (yyyy-MM-dd) or an instant with an offset (yyyy-MM-ddTHH:mm:ssZ).`);
	}

	const parsed = DateTime.fromISO(text, { zone: "utc" });
	if (!parsed.isValid) throw new Error(`--until "${text}" is not a real date.`);
	return parsed.toMillis();
}
