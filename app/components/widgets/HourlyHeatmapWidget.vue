<template>
	<div>
		<p class="text-xs text-muted readout pb-2">{{ rangeLabel }}</p>
		<HourlyHeatmap :start-date="startDate" :end-date="endDate" :open="true" />
	</div>
</template>

<script setup lang="ts">
import HourlyHeatmap from "~/components/HourlyHeatmap.vue";
import type { DashboardWidgetConfig } from "~~/shared/widgets/config";
import { DEFAULT_DATE_RANGE, formatDateRange, resolveDateRange } from "~~/shared/widgets/dateRange";

const props = defineProps<{ config: DashboardWidgetConfig | null }>();

// Presets resolve against the account's "now", not the device's — near a day or
// month boundary the two zones can disagree. See useAccountTimezone.
const { now } = useAccountTimezone();

// The configured range (or the default current-month range when unconfigured /
// for legacy configs), resolved against "now" into concrete dates.
const range = computed(() =>
	props.config?.type === "hourly-heatmap" ? props.config.dateRange : DEFAULT_DATE_RANGE,
);
const resolved = computed(() => resolveDateRange(range.value, now()));
const startDate = computed(() => resolved.value.start.toISODate() ?? "");
const endDate = computed(() => resolved.value.end.toISODate() ?? "");
const rangeLabel = computed(() => formatDateRange(resolved.value.start, resolved.value.end));
</script>
