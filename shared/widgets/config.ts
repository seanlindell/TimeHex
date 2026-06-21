import type { WidgetType } from "./catalog";

/**
 * Per-instance widget configuration. Stored in the `dashboard_widgets.config`
 * jsonb column and typed at the boundary via Drizzle `.$type<…>()`. Widgets that
 * need no configuration simply store `null`.
 *
 * This module is the one place config is validated (server) and shaped (the
 * frontend wrappers read these same types), giving per-type type-safety without
 * a separate config table per widget.
 *
 * The two month-based widgets store a *relative* `monthsAgo` offset (0 = the
 * current month, 1 = last month, …) so a saved layout keeps showing "this month"
 * as time passes. `null` means the default (current month). A config-editing UI
 * is future work; v1 stores `null` and renders the current month.
 */
export type DashboardWidgetConfig =
	| { type: "bucket-totals"; monthsAgo: number }
	| { type: "hourly-heatmap"; monthsAgo: number };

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
 *   wrapper then defaults to the current month). A *malformed* config (e.g. a
 *   negative or non-integer `monthsAgo`) throws `WidgetConfigError` so the whole
 *   save can be rejected.
 */
export function normalizeWidgetConfig(widgetType: WidgetType, config: unknown): DashboardWidgetConfig | null {
	if (!CONFIG_WIDGET_TYPES.has(widgetType) || config == null) return null;

	if (typeof config !== "object") {
		throw new WidgetConfigError(`Invalid config for widget "${widgetType}": expected an object`);
	}

	const monthsAgo = (config as { monthsAgo?: unknown }).monthsAgo;
	if (!isNonNegativeInteger(monthsAgo)) {
		throw new WidgetConfigError(`Invalid monthsAgo for widget "${widgetType}": ${String(monthsAgo)}`);
	}

	return { type: widgetType, monthsAgo } as DashboardWidgetConfig;
}
