import { DateTime, type DateObjectUnits } from "luxon";

/**
 * Reads wall-clock units — year/month/day/hour/… — as a time in `zone`.
 *
 * The hour a zone repeats when its clocks go back names two instants, and
 * Luxon resolves the pair to the earlier one. That is a coin flip for a picker
 * editing an existing timestamp: an entry stored at 01:30 EST, edited only in
 * its seconds, would come back as 01:30 EDT and move an hour into the past.
 * Pass `preferredOffset` (minutes from UTC, as `DateTime.offset` reports it) to
 * keep the instant on the side of the transition it was already on. It is
 * honoured only when it genuinely describes the same wall clock, so a
 * preference carried over from an unrelated date is ignored rather than
 * applied.
 */
export default function fromObjectInZone(
	values: DateObjectUnits,
	zone: string,
	preferredOffset?: number,
): DateTime {
	const dateTime = DateTime.fromObject(values, { zone });

	if (!dateTime.isValid || preferredOffset == null || dateTime.offset === preferredOffset) {
		return dateTime;
	}

	// The two readings of an ambiguous wall clock sit exactly their offset
	// difference apart, so the other candidate is one arithmetic step away.
	const candidate = DateTime.fromMillis(
		dateTime.toMillis() + (dateTime.offset - preferredOffset) * 60 * 1000,
		{ zone },
	);

	const isSameWallClock = candidate.offset === preferredOffset
		&& candidate.year === dateTime.year
		&& candidate.month === dateTime.month
		&& candidate.day === dateTime.day
		&& candidate.hour === dateTime.hour
		&& candidate.minute === dateTime.minute
		&& candidate.second === dateTime.second;

	return isSameWallClock ? candidate : dateTime;
}
