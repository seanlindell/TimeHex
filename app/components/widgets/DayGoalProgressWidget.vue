<template>
	<div>
		<p class="display text-4xl font-semibold text-highlighted">{{ percentage }}<span class="text-2xl text-muted">%</span></p>
		<p class="text-sm text-muted">of today's goals</p>
		<div class="mt-3 h-1 w-full overflow-hidden rounded-full bg-accented" aria-hidden="true">
			<div class="h-full rounded-full bg-primary" :style="{ width: `${percentage}%` }" />
		</div>
	</div>
</template>

<script setup lang="ts">
import type { DashboardWidgetConfig } from "~~/shared/widgets/config";

// Accept (and ignore) the shared config prop so the grid can pass it uniformly.
defineProps<{ config: DashboardWidgetConfig | null }>();

const { watchFetchError } = useApi();

// Today's goal progress, computed server-side in the user's timezone — the same
// value the Today page's big number shows.
const { data, error } = await useFetch<{ percentage: number }>("/api/composite/percentage");
watchFetchError(error, "Couldn't load goal progress");

const percentage = computed(() => Math.max(0, Math.min(100, Math.floor(data.value?.percentage ?? 0))));
</script>
