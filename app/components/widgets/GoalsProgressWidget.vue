<template>
	<GoalsList />
</template>

<script setup lang="ts">
import GoalsList from "~/components/GoalsList.vue";
import type { DashboardWidgetConfig } from "~~/shared/widgets/config";

defineProps<{ config: DashboardWidgetConfig | null }>();
</script>
