<template>
	<DateRangePicker v-model="dateRange" />
</template>

<script setup lang="ts">
import DateRangePicker from "~/components/widgets/DateRangePicker.vue";
import type { DashboardWidgetConfig } from "~~/shared/widgets/config";
import { DEFAULT_DATE_RANGE, type DateRangeConfig } from "~~/shared/widgets/dateRange";

/**
 * Config editor for the Hourly Heatmap widget. Bridges the generic
 * `DateRangePicker` to this widget's `DashboardWidgetConfig` shape: reading the
 * stored range (or the default) and writing back a fully-formed config.
 */
const config = defineModel<DashboardWidgetConfig | null>({ required: true });

const dateRange = computed<DateRangeConfig>({
	get: () => (config.value?.type === "hourly-heatmap" ? config.value.dateRange : DEFAULT_DATE_RANGE),
	set: (range) => {
		config.value = { type: "hourly-heatmap", dateRange: range };
	},
});
</script>
