import type { WidgetType } from "./catalog";
import { parseDateRangeConfig, type DateRangeConfig } from "./dateRange";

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
 *
 * `null` always means the per-widget default.
 */
export type DashboardWidgetConfig =
	| { type: "bucket-totals"; monthsAgo: number }
	| { type: "hourly-heatmap"; dateRange: DateRangeConfig };

/** Widget types that carry config; everything else stores `null`. */
const CONFIG_WIDGET_TYPES = new Set<WidgetType>(["bucket-totals", "hourly-heatmap"]);

/** Thrown when a config-bearing widget is given a malformed config. */
export class WidgetConfigError extends Error {}

function isNonNegativeInteger(value: unknown): value is number {
	return typeof value === "number" && Number.isInteger(value) && value >= 0;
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
export function normalizeWidgetConfig(widgetType: WidgetType, config: unknown): DashboardWidgetConfig | null {
	if (!CONFIG_WIDGET_TYPES.has(widgetType) || config == null) return null;

	if (typeof config !== "object") {
		throw new WidgetConfigError(`Invalid config for widget "${widgetType}": expected an object`);
	}

	if (widgetType === "hourly-heatmap") {
		const rawRange = (config as { dateRange?: unknown }).dateRange;
		if (rawRange == null) return null;
		try {
			return { type: "hourly-heatmap", dateRange: parseDateRangeConfig(rawRange) };
		} catch (error) {
			throw new WidgetConfigError(`Invalid config for widget "${widgetType}": ${(error as Error).message}`);
		}
	}

	// bucket-totals
	const monthsAgo = (config as { monthsAgo?: unknown }).monthsAgo;
	if (!isNonNegativeInteger(monthsAgo)) {
		throw new WidgetConfigError(`Invalid monthsAgo for widget "${widgetType}": ${String(monthsAgo)}`);
	}

	return { type: widgetType, monthsAgo } as DashboardWidgetConfig;
}
