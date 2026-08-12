import { DateTime, type DateObjectUnits } from "luxon";

/**
 * Every instant in `zone` whose wall clock reads exactly like `dateTime`,
 * earliest first — two of them in the hour a zone repeats when its clocks go
 * back, one the rest of the year, and none for a wall clock the zone skips.
 */
function candidatesFor(dateTime: DateTime, zone: string): DateTime[] {
	// An instant is its local clock reading minus its offset, so the reading is
	// recoverable from either side of that identity.
	const localMillis = dateTime.toMillis() + dateTime.offset * 60 * 1000;

	// A transition moves the offset between two values, and both sit within a day
	// of the reading in question — no other offset could have been meant.
	const offsets = new Set([
		dateTime.offset,
		dateTime.minus({ days: 1 }).offset,
		dateTime.plus({ days: 1 }).offset,
	]);

	return [...offsets]
		.map((offset) => DateTime.fromMillis(localMillis - offset * 60 * 1000, { zone }))
		// Keep only the readings the zone agrees with: an offset the zone was not
		// actually on names an instant whose clock reads as something else.
		.filter((candidate) => candidate.toMillis() + candidate.offset * 60 * 1000 === localMillis)
		.sort((a, b) => a.toMillis() - b.toMillis());
}

/**
 * Reads wall-clock units — year/month/day/hour/… — as a time in `zone`.
 *
 * The hour a zone repeats when its clocks go back names two instants, and
 * `DateTime.fromObject` seeds its choice between them from the zone's offset at
 * the current moment: New York's 01:30 on a fall-back date resolves to EDT if
 * the code runs in summer and EST if it runs in winter. Both branches below
 * pick explicitly instead, so the same units always produce the same instant.
 *
 * That choice is a coin flip for a picker editing an existing timestamp: an
 * entry stored at 01:30 EST, edited only in its seconds, would come back as
 * 01:30 EDT and move an hour into the past. Pass `preferredOffset` (minutes
 * from UTC, as `DateTime.offset` reports it) to keep the instant on the side of
 * the transition it was already on. It is honoured only when it genuinely
 * describes the same wall clock, so a preference carried over from an unrelated
 * date is ignored rather than applied. Without one — or with one that does not
 * fit — the earlier of the two instants wins.
 */
export default function fromObjectInZone(
	values: DateObjectUnits,
	zone: string,
	preferredOffset?: number,
): DateTime {
	const dateTime = DateTime.fromObject(values, { zone });
	if (!dateTime.isValid) return dateTime;

	const candidates = candidatesFor(dateTime, zone);

	if (preferredOffset != null) {
		const preferred = candidates.find((candidate) => candidate.offset === preferredOffset);
		if (preferred != null) return preferred;
	}

	// No candidates at all means the zone skips this wall clock entirely (the
	// spring-forward gap); Luxon's own shifted reading is as good an answer as
	// any, and is what the app did before.
	return candidates[0] ?? dateTime;
}
