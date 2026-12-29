/**
 * How a time of day is written: a per-account choice (`settings.clock_format`,
 * #356). Every time of day the web app and the browser extension show goes
 * through this file. Durations and the timestamps in data exports do not.
 *
 * `automatic` is what each place did before the setting existed, so an account
 * that never touches it sees no change: a caller passes the clock its place
 * uses then. The charts, which used to be hard-coded to one clock, follow the
 * reader's locale instead (`localeHourCycle`).
 *
 * Keep this file free of imports: the extension bundles it by relative path.
 */
export const CLOCK_FORMAT_VALUES = ["automatic", "12_hour", "24_hour"] as const;

export type ClockFormat = (typeof CLOCK_FORMAT_VALUES)[number];

export const DEFAULT_CLOCK_FORMAT: ClockFormat = "automatic";

/** Options for the settings page, in the order they are offered. */
export const CLOCK_FORMAT_OPTIONS: { value: ClockFormat; label: string }[] = [
	{ value: "automatic", label: "Automatic" },
	{ value: "12_hour", label: "12-hour (3:05 PM)" },
	{ value: "24_hour", label: "24-hour (15:05)" },
];

export function isClockFormat(value: unknown): value is ClockFormat {
	return typeof value === "string" && (CLOCK_FORMAT_VALUES as readonly string[]).includes(value);
}

/** The two clocks, named as `Intl.DateTimeFormat`'s `hourCycle` names them. */
export type HourCycle = "h12" | "h23";

/** The clock the account chose, or undefined under `automatic`. */
export function chosenHourCycle(format: ClockFormat): HourCycle | undefined {
	switch (format) {
		case "12_hour": return "h12";
		case "24_hour": return "h23";
		default: return undefined;
	}
}

/**
 * The clock a locale writes times with; without one, the device's. The server
 * has a locale of its own, so use this only for what the browser alone renders.
 */
export function localeHourCycle(locale?: string): HourCycle {
	const cycle = new Intl.DateTimeFormat(locale, { hour: "numeric" }).resolvedOptions().hourCycle;
	return cycle === "h23" || cycle === "h24" ? "h23" : "h12";
}

/** The Luxon `toFormat` tokens for a time of day. */
export function clockPattern(cycle: HourCycle, { seconds = false } = {}): string {
	const minutes = seconds ? "mm:ss" : "mm";
	return cycle === "h12" ? `h:${minutes} a` : `HH:${minutes}`;
}

/** The part of a Luxon `DateTime` used here, so the extension needs no Luxon. */
type Formattable = { setLocale: (locale: string) => { toFormat: (pattern: string) => string } };

/**
 * `3:05 PM` or `15:05`, after a date when `date` gives its Luxon tokens.
 * Always in English, like the rest of the app, and built from tokens rather
 * than `Intl` presets, whose spacing differs between engines: the server and
 * every browser write the same text.
 */
export function formatClock(dateTime: Formattable, cycle: HourCycle, { date, seconds }: { date?: string; seconds?: boolean } = {}): string {
	const clock = clockPattern(cycle, { seconds });
	return dateTime.setLocale("en-US").toFormat(date ? `${date}, ${clock}` : clock);
}

/** A stored or served wall clock (`HH:mm`) as `cycle` writes it. Anything else comes back as it is. */
export function formatWallClock(time: string, cycle: HourCycle): string {
	const match = /^(\d{2}):(\d{2})$/.exec(time);
	if (match == null || cycle === "h23") return time;
	const hour = Number(match[1]);
	return `${hour % 12 || 12}:${match[2]} ${hour % 24 < 12 ? "AM" : "PM"}`;
}

/** A whole hour of the day (0–23) for a narrow label: `3pm` or `15:00`. */
export function formatHour(hour: number, cycle: HourCycle): string {
	if (cycle === "h23") return `${String(hour).padStart(2, "0")}:00`;
	return `${hour % 12 || 12}${hour < 12 ? "am" : "pm"}`;
}
