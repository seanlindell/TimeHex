function formatTwoDigits(value: number) {
	return value.toString().padStart(2, "0");
}

/**
 * Elapsed time of a running flow, as H:MM:SS (hours are always shown).
 *
 * `nowMilliseconds` is read off the client clock while `startTimeSeconds` was stamped by
 * the server, so the difference can briefly be negative: the client's
 * once-a-second tick can still be stale when a freshly started flow arrives,
 * and the two clocks need not agree. Clamping at zero keeps the readout from
 * flashing "-1:-1:-1" in that window.
 */
export default function formatFlowDuration(nowMilliseconds: number, startTimeSeconds: number): string {
	const totalSeconds = Math.max(0, nowMilliseconds / 1000 - startTimeSeconds);

	const hours = Math.floor(totalSeconds / 3600);
	const minutes = Math.floor((totalSeconds / 60) % 60);
	const seconds = Math.floor(totalSeconds % 60);

	return `${hours}:${formatTwoDigits(minutes)}:${formatTwoDigits(seconds)}`;
}
