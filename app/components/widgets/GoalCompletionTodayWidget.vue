<template>
	<div class="grow flex flex-col">
		<!-- The chart fills this box, sized by breakpoint in CSS rather than from the window width in script, which the server cannot know (#246). It grows to the height of the widget beside it. -->
		<div v-if="series.length > 1" class="relative grow min-h-[220px] md:min-h-[260px]">
			<div class="absolute inset-0"><ChartsGoalCompletionChart :series="series" :x-axis-span="xAxisSpan" /></div>
		</div>
		<p v-else class="my-auto text-center text-muted py-10">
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
