import { DateTime, type DateObjectUnits } from "luxon";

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

	// Luxon normalizes a skipped time forward. Never submit that different
	// reading on behalf of someone typing a wall clock.
	if (Object.entries(values).some(([unit, value]) => dateTime.get(unit as keyof DateObjectUnits) !== value)) {
		return DateTime.invalid("nonexistent local time");
	}

	const candidates = dateTime.getPossibleOffsets().sort((a, b) => a.toMillis() - b.toMillis());
	return candidates.find(candidate => candidate.offset === preferredOffset) ?? candidates[0]!;
}
