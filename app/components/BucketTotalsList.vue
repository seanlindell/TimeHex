<template>
  <div v-if="bucketTotals != null && bucketTotals.length > 0" class="flex flex-wrap gap-2">
    <div
      v-for="bucket in bucketTotals"
      :key="bucket.TimeBucketId"
      class="inline-flex items-center gap-2.5 rounded-full border border-default bg-elevated pl-3 pr-4 h-11 text-sm"
    >
      <span class="size-3 rounded-full shrink-0" :style="{ backgroundColor: bucket.Color ?? '#5f7a70' }" aria-hidden="true" />
      <span class="font-medium text-highlighted">{{ bucket.Name }}</span>
      <span class="text-muted tabular whitespace-nowrap">
        <span class="font-semibold text-default">{{ Math.round(bucket.TotalDuration / 3600) }}h</span>
        <span class="mx-1.5" aria-hidden="true">·</span>
        <span class="font-semibold text-default">{{ (bucket.TotalDuration / ( 3600 * (daysInMonth ?? 30 ))).toFixed(1) }}h</span>/day
      </span>
    </div>
  </div>
  <p v-else-if="bucketTotals != null" class="text-sm text-muted">Nothing tracked this month.</p>
</template>

<script lang="ts" setup>
import type { BucketTotalView } from "~~/shared/types/view/BucketTotalView";
import { elapsedDaysInMonth, monthRange } from "~~/shared/reports/monthRange";


const props = defineProps<{
  year: number,
  month: number
}>();

// The server defines a "day" in the account's zone, so the current-month/day
// divisor is read through it; the ISO range is date-only and zone-independent.
const { now } = useAccountTimezone();

const range = computed(() => monthRange(props.year, props.month));
const startDate = computed(() => range.value.startDate);
const endDate = computed(() => range.value.endDate);

const daysInMonth = computed(() => elapsedDaysInMonth(props.year, props.month, now()));

const { run } = useApi();

const bucketTotals = asyncComputed(async () => {
  const response = await run(
    () => $fetch<BucketTotalView[]>("/api/bucket/totals?startDate=" + startDate.value + "&endDate=" + endDate.value),
    { errorTitle: "Couldn't load bucket totals" },
  );
  return (response ?? []).toSorted((a, b) => b.TotalDuration - a.TotalDuration);
});


</script>
