<template>
	<div v-if="goalStatuses != null && goalStatuses.length > 0" class="flex flex-wrap justify-center gap-1">
		<GoalJar v-for="goal in goalStatuses" :key="goal.goalId" :goal="goal" />
	</div>
	<p v-else class="text-center text-sm text-muted py-6">No goals for today.</p>
</template>

<script setup lang="ts">
import type { DashboardWidgetConfig } from "~~/shared/widgets/config";
import type { dataGoalStatusType } from "~~/shared/types/dataGoalStatus.interface";

// Accept (and ignore) the shared config prop so the grid can pass it uniformly.
defineProps<{ config: DashboardWidgetConfig | null }>();

const { watchFetchError } = useApi();

// Today's per-goal statuses, computed server-side in the user's timezone — the
// same jars Home and the Today page show.
const { data: goalStatuses, error } = await useFetch<dataGoalStatusType[]>("/api/composite/goals", { key: "composite-goals" });
watchFetchError(error, "Couldn't load goals");
</script>
