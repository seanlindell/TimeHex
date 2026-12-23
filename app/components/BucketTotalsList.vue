<template>
  <div v-if="bucketTotals != null" class="flex gap-2 flex-wrap justify-center">
    <div v-for="bucket in bucketTotals" :key="bucket.TimeBucketId" class="max-w-full min-w-0">
      <div :style="{ 'border-color': bucket.Color ?? '#FFFFFF' }" class="flex flex-col gap-0.5 max-w-full min-w-0 rounded-xl border-3 md:m-2 m-0.5 md:p-3 p-1.5">
        <div :style="'color: ' + bucket.Color" class="items-start md:text-2xl text-lg font-bold wrap-anywhere">
          {{ bucket.Name }}
        </div>

        <div class="flex flex-col align-baseline">
          <div class="text-sm md:text-lg"><span class="font-bold md:text-2xl">{{ Math.round(bucket.TotalDuration / ( 3600 )) }}</span> Hours Total</div>
          <div class="text-sm md:text-lg"><span class="font-bold md:text-2xl">{{ (bucket.TotalDuration / ( 3600 * (daysInMonth ?? 30 ))).toFixed(1) }}</span> Hours Average</div>
        </div>
      </div>
    </div>
  </div>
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
const refreshed = useDataRefreshSignal();

const bucketTotals = asyncComputed(async () => {
  // Read before the request so a write over the page reruns it.
  void refreshed.value;
  const response = await run(
    () => $fetch<BucketTotalView[]>("/api/bucket/totals?startDate=" + startDate.value + "&endDate=" + endDate.value),
    { errorTitle: "Couldn't load bucket totals" },
  );
  return (response ?? []).toSorted((a, b) => b.TotalDuration - a.TotalDuration);
});


</script>

<style>

</style>