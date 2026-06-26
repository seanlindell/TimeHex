<template>
	<URadioGroup v-model="xAxisSpan" :items="spanOptions" legend="X-axis range" />
</template>

<script setup lang="ts">
import type {
	DashboardWidgetConfig,
	GoalCompletionXAxisSpan,
} from "~~/shared/widgets/config";
import { DEFAULT_GOAL_COMPLETION_X_AXIS_SPAN } from "~~/shared/widgets/config";

/**
 * Config editor for the Goal Completion Today widget: chooses whether the x-axis
 * spans the whole day or only the part of the day elapsed so far.
 */
const config = defineModel<DashboardWidgetConfig | null>({ required: true });

const spanOptions: { value: GoalCompletionXAxisSpan; label: string }[] = [
	{ value: "full-day", label: "Whole day (00:00–24:00)" },
	{ value: "day-so-far", label: "Day so far (up to now)" },
];

const xAxisSpan = computed<GoalCompletionXAxisSpan>({
	get: () =>
		config.value?.type === "goal-completion-today"
			? config.value.xAxisSpan
			: DEFAULT_GOAL_COMPLETION_X_AXIS_SPAN,
	set: (span) => {
		config.value = { type: "goal-completion-today", xAxisSpan: span };
	},
});
</script>
