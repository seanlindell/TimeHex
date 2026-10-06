/**
 * A duration as "1h 20m", "45m" or "2h" — the compact form the Agenda layout
 * uses wherever a duration sits next to other numbers (goal rails, the day
 * composition legend, timeline blocks). `formatDuration` keeps the clock form.
 */
export default function formatHoursMinutes(seconds: number): string {
	const totalMinutes = Math.max(0, Math.round(seconds / 60));
	const hours = Math.floor(totalMinutes / 60);
	const minutes = totalMinutes % 60;

	if (hours === 0) return `${minutes}m`;
	if (minutes === 0) return `${hours}h`;
	return `${hours}h ${minutes}m`;
}
