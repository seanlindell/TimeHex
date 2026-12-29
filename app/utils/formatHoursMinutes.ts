/** "6h 45m", "35m", "0m": a length of time to read rather than to calculate with. Seconds are dropped, never rounded up. */
export default function formatHoursMinutes(seconds: number): string {
	const minutes = Math.floor(Math.max(0, seconds) / 60);
	const hours = Math.floor(minutes / 60);
	if (hours === 0) return `${minutes}m`;
	return minutes % 60 === 0 ? `${hours}h` : `${hours}h ${minutes % 60}m`;
}
