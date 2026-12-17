<template>
  <div class="block md:hidden m-1 text-center font-bold text-2xl" aria-hidden="true">
    {{ date.toFormat("EEE, MMM d") }}
  </div>
  <div v-if="dayRecord?.totalPercentage != null" class="flex flex-col justify-center items-center gap-2">
    <DayCompletion :percentage="dayRecord.totalPercentage" :variant="variant" class="self-stretch" />
    <template v-for="goal in dayRecord.goalStatuses" :key="goal.goalId ?? undefined">
      <span class="text-xs font-bold" :style="'color: ' + goal.color">
        {{ goal.code }} - {{ formatDuration(goal.duration) }}: {{ calendarGoalMark(goal, inProgress) }}
        <UTooltip v-if="goal.overrideId != null || goal.goalAddedUpdated" :text="getAsteriskTooltip(goal)">
          <span class="text-base font-bold align-middle">*</span>
        </UTooltip>
      </span>
    </template>
  </div>
</template>

<script lang="ts" setup>
import type { DateTime } from 'luxon';
import type { DayCompletionStyle } from '~~/shared/utils/dayCompletionStyle';

defineProps<{
  dayRecord: dayRecordType | undefined,
  date: DateTime,
  /** Not `style`: Vue normalises a `style` binding as CSS before a component sees it. */
  variant: DayCompletionStyle,
  /** Today, which has not closed: a goal short of its minimum is not failed yet. */
  inProgress: boolean
}>();

function getAsteriskTooltip(goal: { overrideId: number | null, overrideReason: string | null, goalAddedUpdated: boolean }) {
  if (goal.overrideId != null) {
    return goal.overrideReason ?? "Goal override";
  }
  return "Goal added or updated this day";
}
</script>

<style>

</style>