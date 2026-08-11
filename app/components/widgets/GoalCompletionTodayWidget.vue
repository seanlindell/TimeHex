<template>
	<div>
		<ChartsGoalCompletionChart
			v-if="series.length > 1"
			:series="series"
			:x-axis-span="xAxisSpan"
			:height="height"
		/>
		<p v-else class="text-center text-gray-500 dark:text-gray-400 py-10">
			No goal activity yet today.
		</p>
	</div>
</template>

<script setup lang="ts">
import type {
	DashboardWidgetConfig,
	GoalCompletionXAxisSpan,
} from "~~/shared/widgets/config";
import { DEFAULT_GOAL_COMPLETION_X_AXIS_SPAN } from "~~/shared/widgets/config";
import type { GoalCompletionPointView } from "~~/shared/types/view/GoalCompletionPointView";

const props = defineProps<{ config: DashboardWidgetConfig | null }>();

// Per-instance setting: scale the x-axis to the whole day or only up to now.
const xAxisSpan = computed<GoalCompletionXAxisSpan>(() =>
	props.config?.type === "goal-completion-today"
		? props.config.xAxisSpan
		: DEFAULT_GOAL_COMPLETION_X_AXIS_SPAN,
);

const { watchFetchError } = useApi();

// Today's overall goal-completion percentage sampled minute-by-minute (in the
// user's timezone), computed server-side with the same formula the Goal Progress
// circle uses (and including the running flow).
const { data, error } = await useFetch<GoalCompletionPointView[]>(
	"/api/composite/goalcompletionseries",
);
watchFetchError(error, "Couldn't load goal completion");

const series = computed(() => data.value ?? []);

// Fill the available width (the chart is responsive) with a height that adapts to
// the viewport.
const { width } = useWindowSize();
const height = computed(() => (width.value > 768 ? 260 : 220));
</script>
