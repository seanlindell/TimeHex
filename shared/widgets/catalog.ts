/**
 * The single source of truth for the dashboard widget types and their intrinsic
 * size class. Imported by both the server (to validate `widget_type` values) and
 * the frontend (to drive rendering and the responsive grid). The frontend
 * registry (`app/utils/widgets/registry.ts`) maps these same keys to Vue
 * components — components can't live in `shared/`, so it is the companion to this
 * file.
 *
 * Size classes (mobile is always one widget per row):
 * - `small`    — two per row on desktop, full-width on mobile.
 * - `large`    — a full row on desktop, hidden on mobile.
 * - `flexible` — a full row on every screen (like `large`, but visible on mobile).
 */
export type WidgetSize = "small" | "large" | "flexible";

export interface WidgetMeta {
	title: string;
	size: WidgetSize;
}

export const WIDGET_CATALOG = {
	"what-next": { title: "What next", size: "small" },
	"time-activity-today": { title: "Time Activity Today", size: "flexible" },
	"current-flow": { title: "Current Flow", size: "small" },
	"goals-progress": { title: "Goals", size: "small" },
	"day-goal-progress": { title: "Goal Progress", size: "small" },
	"goal-completion-today": { title: "Goal Completion Today", size: "small" },
	"bucket-totals": { title: "Bucket Totals", size: "small" },
	"hourly-heatmap": { title: "Hourly Heatmap", size: "flexible" },
} as const satisfies Record<string, WidgetMeta>;

export type WidgetType = keyof typeof WIDGET_CATALOG;

export const WIDGET_TYPES = Object.keys(WIDGET_CATALOG) as WidgetType[];

export function isWidgetType(key: unknown): key is WidgetType {
	return typeof key === "string" && Object.hasOwn(WIDGET_CATALOG, key);
}

/** The layout a user sees before they have customised anything. */
export const DEFAULT_DASHBOARD: WidgetType[] = ["time-activity-today"];
