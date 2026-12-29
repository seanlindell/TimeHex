<template>
	<div v-if="dayRecord?.totalPercentage != null" class="flex flex-col min-w-0" :class="compact ? 'justify-end gap-1.5 pt-2' : 'gap-2 pt-2'">
		<DayCompletion :percentage="dayRecord.totalPercentage" :variant="variant" :compact="compact" class="self-stretch" />

		<!-- Narrow cells: one mark per goal, filled when the goal was met. The day's page has the times. -->
		<div v-if="compact" class="flex flex-wrap justify-center gap-0.5 min-h-1.5" aria-hidden="true">
			<i
				v-for="goal in dayRecord.goalStatuses"
				:key="goal.goalId ?? undefined"
				class="w-1.5 h-1.5 rounded-full border"
				:style="{ borderColor: goal.color ?? undefined, backgroundColor: calendarGoalMark(goal, inProgress) === '✅' ? (goal.color ?? undefined) : 'transparent' }"
			/>
		</div>

		<div v-else class="mt-auto space-y-0.5">
			<div v-for="goal in dayRecord.goalStatuses" :key="goal.goalId ?? undefined" class="flex items-center gap-1 text-xs tabular-nums leading-snug">
				<span class="ink font-extrabold truncate" :style="{ '--ink': goal.color ?? 'currentColor' }">{{ goal.code }}</span>
				<UTooltip v-if="goal.overrideId != null || goal.goalAddedUpdated" :text="getAsteriskTooltip(goal)">
					<span class="font-bold">*</span>
				</UTooltip>
				<span class="ml-auto whitespace-nowrap text-muted">{{ formatHoursMinutes(goal.duration) }}</span>
				<Icon :name="marks[calendarGoalMark(goal, inProgress)].icon" :class="marks[calendarGoalMark(goal, inProgress)].class" class="shrink-0" aria-hidden="true" />
				<span class="sr-only">{{ marks[calendarGoalMark(goal, inProgress)].label }}</span>
			</div>
		</div>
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

const marks = {
  "✅": { icon: "i-lucide-check", class: "text-primary", label: "met" },
  "❌": { icon: "i-lucide-x", class: "text-error", label: "missed" },
  "—": { icon: "i-lucide-minus", class: "text-muted", label: "in progress" },
} as const;

function getAsteriskTooltip(goal: { overrideId: number | null, overrideReason: string | null, goalAddedUpdated: boolean }) {
  if (goal.overrideId != null) {
    return goal.overrideReason ?? "Goal override";
  }
  return "Goal added or updated this day";
}
</script>
