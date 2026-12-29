<template>
	<!-- Narrow cells: in the middle of the whole cell. The date sits in the corner, over the padding, which is the same below to keep the middle. -->
	<div v-if="dayRecord?.totalPercentage != null" class="flex flex-col min-w-0" :class="compact ? 'justify-center gap-1.5 py-4.5' : 'gap-2 pt-2'">
		<DayCompletion :percentage="dayRecord.totalPercentage" :variant="variant" :compact="compact" class="self-stretch" />

		<!-- Narrow cells: one mark per goal, and the same in words for a screen reader. The Days view has the times. -->
		<template v-if="compact">
			<div class="flex flex-wrap justify-center gap-0.5 min-h-1.5" aria-hidden="true">
				<GoalDot v-for="goal in dayRecord.goalStatuses" :key="goal.goalId ?? undefined" :color="goal.color ?? 'currentColor'" :mark="calendarGoalMark(goal, inProgress)" />
			</div>
			<span class="sr-only">{{ dayRecord.goalStatuses.map((goal) => `${goal.code} ${goalMarks[calendarGoalMark(goal, inProgress)].label}`).join(", ") }}</span>
		</template>

		<CalendarGoals v-else :goals="dayRecord.goalStatuses" :in-progress="inProgress" class="mt-auto space-y-0.5 text-xs" />
	</div>
</template>

<script lang="ts" setup>
import type { DayCompletionStyle } from '~~/shared/utils/dayCompletionStyle';

defineProps<{
  dayRecord: dayRecordType | undefined,
  /** Not `style`: Vue normalises a `style` binding as CSS before a component sees it. */
  variant: DayCompletionStyle,
  /** Today, which has not closed: a goal short of its minimum is not failed yet. */
  inProgress: boolean,
  /** A phone's cell, a seventh of its width. */
  compact: boolean
}>();
</script>
