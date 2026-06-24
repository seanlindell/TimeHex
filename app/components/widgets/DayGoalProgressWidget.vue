<template>
	<div class="flex flex-col items-center justify-center space-y-2">
		<ProgressCircle
			:value="percentage"
			:size="200"
			:stroke-width="12"
			:text-size="'25'"
			:show-label="false"
		/>
		<span class="text-center md:text-2xl text-lg font-bold">Goal Progress</span>
	</div>
</template>

<script setup lang="ts">
import ProgressCircle from "~/components/ProgressCircle/ProgressCircle.vue";
import type { DashboardWidgetConfig } from "~~/shared/widgets/config";

// Accept (and ignore) the shared config prop so the grid can pass it uniformly.
defineProps<{ config: DashboardWidgetConfig | null }>();

const { watchFetchError } = useApi();

// Today's goal progress, computed server-side in the user's timezone — the same
// value the Day Summary screen's "Goal Progress" circle shows.
const { data, error } = await useFetch<{ percentage: number }>("/api/composite/percentage");
watchFetchError(error, "Couldn't load goal progress");

const percentage = computed(() => Math.floor(data.value?.percentage ?? 0));
</script>
