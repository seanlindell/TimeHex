/**
 * "6h 45m", "35m", "20s", "0m": a length of time to read rather than to
 * calculate with. From a minute up the seconds are dropped, never rounded up;
 * below one they are shown, so a goal missed by 20 seconds is not "0m short".
 */
export default function formatHoursMinutes(seconds: number): string {
	const whole = Math.floor(Math.max(0, seconds));
	if (whole > 0 && whole < 60) return `${whole}s`;
	const minutes = Math.floor(whole / 60);
	const hours = Math.floor(minutes / 60);
	if (hours === 0) return `${minutes}m`;
	return minutes % 60 === 0 ? `${hours}h` : `${hours}h ${minutes % 60}m`;
}
