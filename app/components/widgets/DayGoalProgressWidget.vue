<template>
	<div class="grow flex flex-col items-center justify-center gap-4 py-4">
		<HexScore :value="percentage" :size="216" :stroke="8" />
		<p v-if="goals?.length" class="text-muted"><span class="font-bold text-highlighted">{{ met }} of {{ goals.length }}</span> goals met</p>
	</div>
</template>

<script setup lang="ts">
import HexScore from "~/components/HexScore.vue";
import type { dataGoalStatusType } from "~~/shared/types/dataGoalStatus.interface";
import type { DashboardWidgetConfig } from "~~/shared/widgets/config";

// Accept (and ignore) the shared config prop so the grid can pass it uniformly.
defineProps<{ config: DashboardWidgetConfig | null }>();

const { watchFetchError } = useApi();

// Today's goal progress, computed server-side in the user's timezone — the same
// value the Day Summary screen's score shows.
const { data, error } = await useFetch<{ percentage: number }>("/api/composite/percentage");
watchFetchError(error, "Couldn't load goal progress");

const percentage = computed(() => Math.floor(data.value?.percentage ?? 0));

// The request the Goals widget makes, which Nuxt shares between the two.
const { data: goals, error: goalsError } = await useFetch<dataGoalStatusType[]>("/api/composite/goals");
watchFetchError(goalsError, "Couldn't load goals");
const met = computed(() => (goals.value ?? []).filter((goal) => goal.status === "complete").length);
</script>
