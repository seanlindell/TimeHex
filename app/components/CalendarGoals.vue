<template>
	<!-- A day's goals on the Month Report: code, time, and whether each was met. -->
	<div>
		<div v-for="goal in goals" :key="goal.goalId ?? undefined" class="flex items-center gap-1 min-w-0 tabular-nums leading-snug">
			<span class="ink font-extrabold truncate" :style="{ '--ink': goal.color ?? 'currentColor' }">{{ goal.code }}</span>{{ " " }}
			<UTooltip v-if="goal.overrideId != null || goal.goalAddedUpdated" :text="note(goal)">
				<span class="font-bold">*<span class="sr-only"> {{ note(goal) }} </span></span>
			</UTooltip>
			<span class="ml-auto whitespace-nowrap text-muted">{{ formatHoursMinutes(goal.duration) }}</span>{{ " " }}
			<Icon :name="goalMarks[calendarGoalMark(goal, inProgress)].icon" :class="goalMarks[calendarGoalMark(goal, inProgress)].class" class="shrink-0" aria-hidden="true" />
			<span class="sr-only">{{ goalMarks[calendarGoalMark(goal, inProgress)].label }}</span>
		</div>
	</div>
</template>

<script lang="ts" setup>
defineProps<{ goals: dayRecordType["goalStatuses"]; inProgress: boolean }>();

function note(goal: { overrideId: number | null; overrideReason: string | null }) {
	return goal.overrideId != null ? goal.overrideReason ?? "Goal override" : "Goal added or updated this day";
}
</script>
