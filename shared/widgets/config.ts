import type { WidgetType } from "./catalog";
import { parseDateRangeConfig, type DateRangeConfig, type ParseDateRangeOptions } from "./dateRange";

/**
 * Per-instance widget configuration. Stored in the `dashboard_widgets.config`
 * jsonb column and typed at the boundary via Drizzle `.$type<…>()`. Widgets that
 * need no configuration simply store `null`.
 *
 * This module is the one place config is validated (server) and shaped (the
 * frontend wrappers read these same types), giving per-type type-safety without
 * a separate config table per widget.
 *
 * - `bucket-totals` stores a *relative* `monthsAgo` offset (0 = the current
 *   month, 1 = last month, …) so a saved layout keeps meaning "this month" as
 *   time passes.
 * - `hourly-heatmap` stores a reusable `DateRangeConfig` (see
 *   `shared/widgets/dateRange.ts`) describing the start/end of the range to show.
 * - `goal-completion-today` stores how its x-axis is scaled: the whole day
 *   (`full-day`, 00:00–24:00) or only up to now (`day-so-far`).
 *
 * `null` always means the per-widget default.
 */
export type DashboardWidgetConfig =
	| { type: "bucket-totals"; monthsAgo: number }
	| { type: "hourly-heatmap"; dateRange: DateRangeConfig }
	| { type: "goal-completion-today"; xAxisSpan: GoalCompletionXAxisSpan };

/** How the Goal Completion Today widget scales its x-axis. */
export type GoalCompletionXAxisSpan = "full-day" | "day-so-far";

/** Default x-axis span: the full day, matching the widget's original behaviour. */
export const DEFAULT_GOAL_COMPLETION_X_AXIS_SPAN: GoalCompletionXAxisSpan =
	"full-day";

/** Widget types that carry config; everything else stores `null`. */
const CONFIG_WIDGET_TYPES = new Set<WidgetType>([
	"bucket-totals",
	"hourly-heatmap",
	"goal-completion-today",
]);

/** Upper bound for `bucket-totals` `monthsAgo` (100 years), keeping month math in valid calendar years. */
export const MAX_MONTHS_AGO = 1200;

/** Thrown when a config-bearing widget is given a malformed config. */
export class WidgetConfigError extends Error {}

function describeValue(value: unknown): string {
	if (typeof value === "string" || typeof value === "number" || typeof value === "boolean" || value == null) {
		return String(value);
	}
	return Array.isArray(value) ? "array" : typeof value;
}

function isValidMonthsAgo(value: unknown): value is number {
	return (
		typeof value === "number" &&
		Number.isSafeInteger(value) &&
		value >= 0 &&
		value <= MAX_MONTHS_AGO
	);
}

/**
 * Validates and normalises the config for one widget instance.
 *
 * - Config-less widget types → always `null` (any supplied config is ignored).
 * - Config-bearing widget types → a missing/`null` config stays `null` (the
 *   wrapper then falls back to the widget's default). A *malformed* config throws
 *   `WidgetConfigError` so the whole save can be rejected.
 *
 * Legacy `hourly-heatmap` configs that only carried `monthsAgo` (before the range
 * picker existed) have no `dateRange`, so they normalise to `null` — the widget
 * then renders the default current-month range.
 */
export function normalizeWidgetConfig(
	widgetType: WidgetType,
	config: unknown,
	options?: ParseDateRangeOptions,
): DashboardWidgetConfig | null {
	if (!CONFIG_WIDGET_TYPES.has(widgetType) || config == null) return null;

	if (typeof config !== "object" || Array.isArray(config)) {
		throw new WidgetConfigError(
			`Invalid config for widget "${widgetType}": expected an object`,
		);
	}

	if (widgetType === "hourly-heatmap") {
		const rawRange = (config as { dateRange?: unknown }).dateRange;
		if (rawRange == null) return null;
		try {
			return {
				type: "hourly-heatmap",
				dateRange: parseDateRangeConfig(rawRange, options),
			};
		} catch (error) {
			throw new WidgetConfigError(
				`Invalid config for widget "${widgetType}": ${(error as Error).message}`,
			);
		}
	}

	if (widgetType === "goal-completion-today") {
		const span = (config as { xAxisSpan?: unknown }).xAxisSpan;
		if (span !== "full-day" && span !== "day-so-far") {
			throw new WidgetConfigError(
				`Invalid xAxisSpan for widget "${widgetType}": ${describeValue(span)}`,
			);
		}
		return { type: "goal-completion-today", xAxisSpan: span };
	}

	// bucket-totals
	const monthsAgo = (config as { monthsAgo?: unknown }).monthsAgo;
	if (!isValidMonthsAgo(monthsAgo)) {
		throw new WidgetConfigError(
			`Invalid monthsAgo for widget "${widgetType}": ${describeValue(monthsAgo)} (expected an integer from 0 to ${MAX_MONTHS_AGO})`,
		);
	}

	return { type: widgetType, monthsAgo } as DashboardWidgetConfig;
}
