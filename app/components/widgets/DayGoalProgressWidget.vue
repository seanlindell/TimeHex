<template>
	<div class="flex flex-col items-center justify-center py-2">
		<CompletionRing :value="percentage" :size="176" label="of today's goals" />
	</div>
</template>

<script setup lang="ts">
import type { DashboardWidgetConfig } from "~~/shared/widgets/config";

// Accept (and ignore) the shared config prop so the grid can pass it uniformly.
defineProps<{ config: DashboardWidgetConfig | null }>();

const { watchFetchError } = useApi();

// Today's goal progress, computed server-side in the user's timezone — the same
// value the Home and Today rings show.
const { data, error } = await useFetch<{ percentage: number }>("/api/composite/percentage", { key: "composite-percentage" });
watchFetchError(error, "Couldn't load goal progress");

const percentage = computed(() => Math.floor(data.value?.percentage ?? 0));
</script>
