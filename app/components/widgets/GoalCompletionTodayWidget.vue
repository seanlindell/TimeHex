<template>
	<div>
		<!-- The chart fills this box, sized by breakpoint in CSS rather than from the window width in script, which the server cannot know (#246). -->
		<div v-if="series.length > 1" class="h-[220px] md:h-[260px]">
			<ChartsGoalCompletionChart :series="series" :x-axis-span="xAxisSpan" />
		</div>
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
</script>
