<template>
	<div class="flex justify-center py-4">
		<HexScore :value="percentage" :size="200" :stroke="8" />
	</div>
</template>

<script setup lang="ts">
import HexScore from "~/components/HexScore.vue";
import type { DashboardWidgetConfig } from "~~/shared/widgets/config";

// Accept (and ignore) the shared config prop so the grid can pass it uniformly.
defineProps<{ config: DashboardWidgetConfig | null }>();

const { watchFetchError } = useApi();

// Today's goal progress, computed server-side in the user's timezone — the same
// value the Day Summary screen's score shows.
const { data, error } = await useFetch<{ percentage: number }>("/api/composite/percentage");
watchFetchError(error, "Couldn't load goal progress");

const percentage = computed(() => Math.floor(data.value?.percentage ?? 0));
</script>
