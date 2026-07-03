<template>
	<div class="flex gap-2 flex-wrap justify-center">
		<GoalStatusBlock v-for="goal in goalStatuses" :key="goal.name" :goal="goal" />
	</div>
</template>

<script setup lang="ts">
import type { DashboardWidgetConfig } from "~~/shared/widgets/config";
import type { dataGoalStatusType } from "~~/shared/types/dataGoalStatus.interface";

// Accept (and ignore) the shared config prop so the grid can pass it uniformly.
defineProps<{ config: DashboardWidgetConfig | null }>();

const { watchFetchError } = useApi();

// Today's per-goal statuses, computed server-side in the user's timezone — the
// same goal blocks the Day Summary screen shows.
const { data: goalStatuses, error } = await useFetch<dataGoalStatusType[]>("/api/composite/goals");
watchFetchError(error, "Couldn't load goals");
</script>
