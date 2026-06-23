<template>
	<div>
		<p class="text-center text-sm text-muted">{{ rangeLabel }}</p>
		<HourlyHeatmap :start-date="startDate" :end-date="endDate" :open="true" />
	</div>
</template>

<script setup lang="ts">
import { DateTime } from "luxon";
import HourlyHeatmap from "~/components/HourlyHeatmap.vue";
import type { DashboardWidgetConfig } from "~~/shared/widgets/config";
import { DEFAULT_DATE_RANGE, formatDateRange, resolveDateRange } from "~~/shared/widgets/dateRange";

const props = defineProps<{ config: DashboardWidgetConfig | null }>();

// The configured range (or the default current-month range when unconfigured /
// for legacy configs), resolved against "now" into concrete dates.
const range = computed(() =>
	props.config?.type === "hourly-heatmap" ? props.config.dateRange : DEFAULT_DATE_RANGE,
);
const resolved = computed(() => resolveDateRange(range.value, DateTime.now()));
const startDate = computed(() => resolved.value.start.toISODate() ?? "");
const endDate = computed(() => resolved.value.end.toISODate() ?? "");
const rangeLabel = computed(() => formatDateRange(resolved.value.start, resolved.value.end));
</script>
