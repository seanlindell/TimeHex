<template>
	<div v-if="goalStatuses && goalStatuses.length > 0" class="flex flex-col gap-3">
		<CockpitGoalGauge v-for="goal in goalStatuses" :key="goal.goalId" :goal="goal" />
	</div>
	<p v-else-if="goalStatuses" class="text-sm text-muted">No goals apply today.</p>
</template>

<script setup lang="ts">
import type { DashboardWidgetConfig } from "~~/shared/widgets/config";
import type { dataGoalStatusType } from "~~/shared/types/dataGoalStatus.interface";

// Accept (and ignore) the shared config prop so the grid can pass it uniformly.
defineProps<{ config: DashboardWidgetConfig | null }>();

const { watchFetchError } = useApi();

// Today's per-goal statuses, computed server-side in the user's timezone — the
// same gauges the status panel and the day page show.
const { data: goalStatuses, error } = await useFetch<dataGoalStatusType[]>("/api/composite/goals");
watchFetchError(error, "Couldn't load goals");
</script>
