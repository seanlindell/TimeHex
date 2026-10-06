<template>
	<div class="flex flex-col items-center justify-center gap-1 py-2">
		<CockpitRadialGauge :value="percentage" :size="160" :stroke="10" label="of goals" />
		<span class="text-sm text-muted">Goal progress today</span>
	</div>
</template>

<script setup lang="ts">
import type { DashboardWidgetConfig } from "~~/shared/widgets/config";

// Accept (and ignore) the shared config prop so the grid can pass it uniformly.
defineProps<{ config: DashboardWidgetConfig | null }>();

const { watchFetchError } = useApi();

// Today's goal progress, computed server-side in the user's timezone — the same
// value the status panel's dial shows.
const { data, error } = await useFetch<{ percentage: number }>("/api/composite/percentage");
watchFetchError(error, "Couldn't load goal progress");

const percentage = computed(() => Math.floor(data.value?.percentage ?? 0));
</script>
