<template>
  <div class="block md:hidden mb-1 font-semibold text-sm text-default" aria-hidden="true">
    {{ date.toFormat("EEE, MMM d") }}
  </div>
  <div v-if="dayRecord?.totalPercentage != null" class="flex flex-col gap-1.5">
    <DayCompletion :percentage="dayRecord.totalPercentage" :variant="variant" class="self-stretch" />
    <ul class="flex flex-col gap-0.5">
      <li v-for="goal in dayRecord.goalStatuses" :key="goal.name ?? ''" class="flex items-center gap-1 text-[11px] leading-tight text-default">
        <span class="size-2 rounded-full shrink-0" :style="{ backgroundColor: goal.color ?? undefined }" aria-hidden="true" />
        <span class="font-medium truncate">{{ goal.code }}</span>
        <span class="text-muted tabular shrink-0">{{ formatDuration(goal.duration) }}</span>
        <UIcon v-if="isMet(goal)" name="i-lucide-check" class="size-3 text-primary shrink-0 ml-auto" aria-hidden="true" />
        <UIcon v-else name="i-lucide-x" class="size-3 text-error shrink-0 ml-auto" aria-hidden="true" />
        <span class="sr-only">{{ isMet(goal) ? "met" : "missed" }}</span>
        <UTooltip v-if="goal.overrideId != null || goal.goalAddedUpdated" :text="getAsteriskTooltip(goal)">
          <span class="text-sm font-semibold align-middle text-primary">*</span>
        </UTooltip>
      </li>
    </ul>
  </div>
</template>

<script lang="ts" setup>
import type { DateTime } from 'luxon';
import type { DayCompletionStyle } from '~~/shared/utils/dayCompletionStyle';

const _props = defineProps<{
  dayRecord: dayRecordType | undefined,
  date: DateTime,
  /** Not `style`: Vue normalises a `style` binding as CSS before a component sees it. */
  variant: DayCompletionStyle
}>();

function isMet(goal: {
    min: number | null,
    max: number | null,
    duration: number,
  }) {
  if (goal.min == null && goal.max == null) return true;
  if (goal.min != null && goal.duration < goal.min) return false;
  if (goal.max != null && goal.duration > goal.max) return false;
  return true;
}

function getAsteriskTooltip(goal: { overrideId: number | null, overrideReason: string | null, goalAddedUpdated: boolean }) {
  if (goal.overrideId != null) {
    return goal.overrideReason ?? "Goal override";
  }
  return "Goal added or updated this day";
}
</script>
