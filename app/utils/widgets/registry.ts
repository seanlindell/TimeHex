import { defineAsyncComponent, type Component } from "vue";
import {
	WIDGET_CATALOG,
	type WidgetMeta,
	type WidgetType,
} from "~~/shared/widgets/catalog";
import type { DashboardWidgetConfig } from "~~/shared/widgets/config";

/**
 * Frontend companion to the shared widget catalog: maps each widget type to its
 * catalog metadata plus the Vue component that renders it. Components are
 * lazy-loaded so each widget is its own chunk. Components can't live in
 * `shared/`, which is why the component map lives here rather than in the catalog.
 */
export interface WidgetRegistryEntry extends WidgetMeta {
	component: Component;
	/**
	 * Optional editor component for this widget's per-instance config, shown in a
	 * modal from the dashboard's edit mode. It `v-model`s the widget's
	 * `DashboardWidgetConfig | null`. Widgets without configurable settings omit it.
	 */
	configComponent?: Component;
}

export const WIDGET_REGISTRY: Record<WidgetType, WidgetRegistryEntry> = {
	"what-next": {
		...WIDGET_CATALOG["what-next"],
		component: defineAsyncComponent(() => import("~/components/widgets/WhatNextWidget.vue")),
	},
	"time-activity-today": {
		...WIDGET_CATALOG["time-activity-today"],
		component: defineAsyncComponent(
			() => import("~/components/widgets/TimeActivityTodayWidget.vue"),
		),
	},
	"current-flow": {
		...WIDGET_CATALOG["current-flow"],
		component: defineAsyncComponent(
			() => import("~/components/widgets/CurrentFlowWidget.vue"),
		),
	},
	"goals-progress": {
		...WIDGET_CATALOG["goals-progress"],
		component: defineAsyncComponent(
			() => import("~/components/widgets/GoalsProgressWidget.vue"),
		),
	},
	"day-goal-progress": {
		...WIDGET_CATALOG["day-goal-progress"],
		component: defineAsyncComponent(
			() => import("~/components/widgets/DayGoalProgressWidget.vue"),
		),
	},
	"goal-completion-today": {
		...WIDGET_CATALOG["goal-completion-today"],
		component: defineAsyncComponent(
			() => import("~/components/widgets/GoalCompletionTodayWidget.vue"),
		),
		configComponent: defineAsyncComponent(
			() => import("~/components/widgets/GoalCompletionTodayConfig.vue"),
		),
	},
	"bucket-totals": {
		...WIDGET_CATALOG["bucket-totals"],
		component: defineAsyncComponent(
			() => import("~/components/widgets/BucketTotalsWidget.vue"),
		),
	},
	"hourly-heatmap": {
		...WIDGET_CATALOG["hourly-heatmap"],
		component: defineAsyncComponent(
			() => import("~/components/widgets/HourlyHeatmapWidget.vue"),
		),
		configComponent: defineAsyncComponent(
			() => import("~/components/widgets/HourlyHeatmapConfig.vue"),
		),
	},
};

/**
 * One placed widget in the editable dashboard. `uid` is a client-only stable key
 * (duplicates of the same type are allowed, so the type can't be the key); order
 * in the array is the display order.
 */
export interface DashboardWidgetItem {
	uid: string;
	widgetType: WidgetType;
	config: DashboardWidgetConfig | null;
}
