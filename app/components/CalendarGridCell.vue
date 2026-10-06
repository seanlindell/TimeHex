<template>
  <div class="md:hidden flex items-center gap-2" aria-hidden="true">
    <span :class="['text-sm font-semibold', isToday ? 'text-primary' : 'text-highlighted']">{{ date.toFormat("EEE, MMM d") }}</span>
  </div>
  <div v-if="dayRecord?.totalPercentage != null || composition.length" class="mt-1 flex flex-col gap-1.5">
    <div class="flex items-center justify-between gap-2">
      <DayCompletion v-if="dayRecord?.totalPercentage != null" :percentage="dayRecord.totalPercentage" :variant="variant" :class="{ 'flex-1': variant === 'bar' || variant === 'ticks' }" />
      <span v-if="composition.length" class="ml-auto shrink-0 text-xs tabular-nums text-muted">{{ formatHoursMinutes(trackedSeconds) }}</span>
    </div>
    <!-- The day's buckets, as shares of what was tracked. -->
    <div v-if="composition.length" class="flex h-1.5 gap-px overflow-hidden rounded-full" :title="compositionTitle" aria-hidden="true">
      <span v-for="share in composition" :key="share.key" class="h-full" :style="{ width: `${(share.seconds / trackedSeconds) * 100}%`, backgroundColor: share.color }" />
    </div>
    <span v-if="composition.length" class="sr-only">Tracked {{ compositionTitle }}</span>
    <div v-if="dayRecord?.totalPercentage != null" class="flex flex-wrap gap-1">
      <span
        v-for="goal in dayRecord.goalStatuses"
        :key="goal.name ?? goal.goalId ?? ''"
        class="inline-flex items-center gap-0.5 rounded-sm px-1 text-[11px] font-semibold leading-4"
        :style="{ color: goal.color ?? undefined, backgroundColor: `color-mix(in oklab, ${goal.color ?? 'currentColor'} 12%, transparent)` }"
        :title="`${goal.name ?? goal.code}: ${formatHoursMinutes(goal.duration)}${isMet(goal) ? ', met' : ', missed'}`"
      >
        {{ goal.code }}
        <UIcon :name="isMet(goal) ? 'i-lucide-check' : 'i-lucide-x'" class="size-3" aria-hidden="true" />
        <span class="sr-only">{{ goal.name }} {{ formatHoursMinutes(goal.duration) }}, {{ isMet(goal) ? "met" : "missed" }}</span>
        <UTooltip v-if="goal.overrideId != null || goal.goalAddedUpdated" :text="getAsteriskTooltip(goal)">
          <span class="font-bold">*</span>
        </UTooltip>
      </span>
    </div>
  </div>
</template>

<script lang="ts" setup>
import type { DateTime } from 'luxon';
import type { DayCompletionStyle } from '~~/shared/utils/dayCompletionStyle';

/** One bucket's share of a day's tracked time. */
export interface DayBucketShare {
  key: string;
  name: string;
  color: string;
  seconds: number;
}

const props = withDefaults(defineProps<{
  dayRecord: dayRecordType | undefined,
  date: DateTime,
  /** Not `style`: Vue normalises a `style` binding as CSS before a component sees it. */
  variant: DayCompletionStyle,
  isToday?: boolean,
  /** The day's tracked time by bucket, largest first. */
  composition?: DayBucketShare[],
}>(), { isToday: false, composition: () => [] });

const trackedSeconds = computed(() => props.composition.reduce((sum, share) => sum + share.seconds, 0));

const compositionTitle = computed(() => props.composition
  .map((share) => `${share.name} ${formatHoursMinutes(share.seconds)}`)
  .join(", "));

function isMet(goal: {
    min: number | null,
    max: number | null,
    duration: number,
  }) {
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
