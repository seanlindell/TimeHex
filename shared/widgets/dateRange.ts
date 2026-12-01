import { DateTime } from "luxon";
import isIsoDate from "../utils/isIsoDate";

/**
 * A reusable date-range configuration shared by dashboard widgets.
 *
 * A range has two *bounds* (start and end), and each bound is either a fixed
 * calendar date or one of a handful of *presets* that resolve relative to "now"
 * (so a saved layout keeps meaning "this month", "today", etc. as time passes).
 *
 * This module is deliberately self-contained — it knows nothing about widgets or
 * the widget catalog — so any widget that wants a configurable date range can
 * reuse the same model, resolver, formatter and validator. `shared/widgets/config.ts`
 * is the first consumer (the Hourly Heatmap widget).
 */

/** The relative presets a bound can resolve to, evaluated against "now". */
export const DATE_RANGE_PRESETS = [
	"today",
	"start-of-week",
	"end-of-week",
	"start-of-month",
	"end-of-month",
	"start-of-year",
	"end-of-year",
] as const;

export type DateRangePreset = (typeof DATE_RANGE_PRESETS)[number];

/** Human-readable labels for each preset (used by the config-editing UI). */
export const DATE_RANGE_PRESET_LABELS: Record<DateRangePreset, string> = {
	today: "Today",
	"start-of-week": "Start of the current week",
	"end-of-week": "End of the current week",
	"start-of-month": "Start of the current month",
	"end-of-month": "End of the current month",
	"start-of-year": "Start of the current year",
	"end-of-year": "End of the current year",
};

/**
 * One end of a range: either a `preset` resolved relative to now, or a `fixed`
 * ISO calendar date (`YYYY-MM-DD`).
 */
export type DateBound = { kind: "preset"; preset: DateRangePreset } | { kind: "fixed"; date: string };

export type DateRangeConfig = {
	start: DateBound;
	end: DateBound;
};

/**
 * The default range: the current month. Preserves the behaviour the Hourly
 * Heatmap widget had before it became configurable (it always showed this month).
 */
export const DEFAULT_DATE_RANGE: DateRangeConfig = {
	start: { kind: "preset", preset: "start-of-month" },
	end: { kind: "preset", preset: "end-of-month" },
};

function isPreset(value: unknown): value is DateRangePreset {
	return typeof value === "string" && (DATE_RANGE_PRESETS as readonly string[]).includes(value);
}

/**
 * Start of the Sunday-based week containing `now`. Luxon weeks are ISO
 * (Monday-start), but this app treats Sunday as the first day of the week (it
 * matches the heatmap's day labels). `weekday` is 1 (Mon)–7 (Sun), so Sunday
 * maps to 0 days back, Monday to 1, … Saturday to 6.
 */
function startOfSundayWeek(now: DateTime): DateTime {
	return now.startOf("day").minus({ days: now.weekday % 7 });
}

/** Resolves a single bound to a concrete date, relative to `now`. */
export function resolveDateBound(bound: DateBound, now: DateTime): DateTime {
	if (bound.kind === "fixed") {
		return DateTime.fromISO(bound.date);
	}
	switch (bound.preset) {
		case "today":
			return now;
		case "start-of-week":
			return startOfSundayWeek(now);
		case "end-of-week":
			return startOfSundayWeek(now).plus({ days: 6 }).endOf("day");
		case "start-of-month":
			return now.startOf("month");
		case "end-of-month":
			return now.endOf("month");
		case "start-of-year":
			return now.startOf("year");
		case "end-of-year":
			return now.endOf("year");
	}
}

/** Resolves both bounds of a range to concrete dates, relative to `now`. */
export function resolveDateRange(config: DateRangeConfig, now: DateTime): { start: DateTime; end: DateTime } {
	return {
		start: resolveDateBound(config.start, now),
		end: resolveDateBound(config.end, now),
	};
}

/** Formats a resolved range as a compact human label, e.g. "Jun 1 – Jun 30, 2026". */
export function formatDateRange(start: DateTime, end: DateTime): string {
	if (!start.isValid || !end.isValid) return "";
	const startLabel = start.year === end.year ? start.toFormat("LLL d") : start.toFormat("LLL d, yyyy");
	return `${startLabel} – ${end.toFormat("LLL d, yyyy")}`;
}

/**
 * Validates and normalises an unknown value into a `DateRangeConfig`.
 *
 * Throws a plain `Error` (with a developer-facing message) on any malformed
 * shape — an unknown preset, a non-ISO `fixed` date, or a missing/invalid bound.
 * It intentionally throws rather than importing the widget-specific
 * `WidgetConfigError`, keeping this module free of any dependency on the widget
 * config layer; the caller wraps the error as it sees fit.
 */
export function parseDateRangeConfig(value: unknown): DateRangeConfig {
	if (typeof value !== "object" || value === null || Array.isArray(value)) {
		throw new Error("Invalid date range: expected an object with start and end bounds");
	}
	const { start, end } = value as { start?: unknown; end?: unknown };
	return { start: parseDateBound(start, "start"), end: parseDateBound(end, "end") };
}

function parseDateBound(value: unknown, which: "start" | "end"): DateBound {
	if (typeof value !== "object" || value === null || Array.isArray(value)) {
		throw new Error(`Invalid date range ${which}: expected a bound object`);
	}
	const bound = value as { kind?: unknown; preset?: unknown; date?: unknown };

	if (bound.kind === "preset") {
		if (!isPreset(bound.preset)) {
			throw new Error(`Invalid date range ${which}: unknown preset "${String(bound.preset)}"`);
		}
		return { kind: "preset", preset: bound.preset };
	}

	if (bound.kind === "fixed") {
		if (!isIsoDate(bound.date)) {
			throw new Error(`Invalid date range ${which}: "${String(bound.date)}" is not an ISO date`);
		}
		return { kind: "fixed", date: bound.date };
	}

	throw new Error(`Invalid date range ${which}: unknown kind "${String(bound.kind)}"`);
}
