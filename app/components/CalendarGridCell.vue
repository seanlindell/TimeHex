<template>
  <div class="block md:hidden m-1 text-center font-bold text-2xl">
    <ULink :to="`/day/${date.toISODate()}`">{{ date.toFormat("EEE, MMM d") }}</ULink>
  </div>
  <div v-if="dayRecord?.totalPercentage != null" class="flex flex-col justify-center items-center gap-2">
    <span :style="'color: ' + getGradientColor(dayRecord?.totalPercentage ?? 0)" class="text-lg font-bold text-center">
      {{ dayRecord?.totalPercentage.toFixed(2) }}%
    </span>
    <v-for v-for="goal in dayRecord.goalStatuses"  :key="goal.name">
      <span v-if="dayRecord?.goalStatuses" class="text-xs font-bold" :style="'color: ' + goal.color">
        {{ goal.code }} - {{ formatDuration(goal.duration) }}: {{ getGoalStatus(goal) }}
        <UTooltip v-if="goal.overrideId != null || goal.goalAddedUpdated" :text="getAsteriskTooltip(goal)">
          <span class="text-base font-bold align-middle">*</span>
        </UTooltip>
      </span>
    </v-for>
  </div>
</template>

<script lang="ts" setup>
import type { DateTime } from 'luxon';

const _props = defineProps<{
  dayRecord: dayRecordType | undefined,
  date: DateTime
}>();

function getGoalStatus(goal: { 
    name: string | null, 
    code: string | null, 
    color: string | null, 
    min: number | null, 
    max: number | null, 
    duration: number, 
    weight: string | number | null 
  }) {
  if (goal.min == null && goal.max == null) {
    return "✅";
  }
  if (goal.min != null && goal.duration < goal.min) {
    return "❌";
  }
  if (goal.max != null && goal.duration > goal.max) {
    return "❌";
  }
  return "✅";
}

function getAsteriskTooltip(goal: { overrideId: number | null, overrideReason: string | null, goalAddedUpdated: boolean }) {
  if (goal.overrideId != null) {
    return goal.overrideReason ?? "Goal override";
  }
  return "Goal added or updated this day";
}
</script>

<style>

</style>