<template>
	<ul v-if="goalStatuses?.length" class="space-y-1">
		<GoalProgressRow v-for="goal in goalStatuses" :key="goal.goalId" :goal="goal" />
	</ul>
	<p v-else class="py-8 text-center text-muted">No goals yet. <ULink to="/goal" class="font-semibold text-primary">Create a goal</ULink></p>
</template>

<script setup lang="ts">
import GoalProgressRow from "~/components/GoalProgressRow.vue";
import type { DashboardWidgetConfig } from "~~/shared/widgets/config";
import type { dataGoalStatusType } from "~~/shared/types/dataGoalStatus.interface";

// Accept (and ignore) the shared config prop so the grid can pass it uniformly.
defineProps<{ config: DashboardWidgetConfig | null }>();

const { watchFetchError } = useApi();

// Today's per-goal statuses, computed server-side in the user's timezone — the
// same goal rows the Day Summary screen shows.
const { data: goalStatuses, error } = await useFetch<dataGoalStatusType[]>("/api/composite/goals");
watchFetchError(error, "Couldn't load goals");
</script>
