<template>
  <div v-if="bucketTotals != null" class="flex gap-2 flex-wrap justify-center">
    <div v-for="bucket in bucketTotals" :key="bucket.TimeBucketId">
      <div :style="{ 'border-color': bucket.Color ?? '#FFFFFF' }" class="flex flex-col gap-0.5 rounded-xl border-3 md:m-2 m-0.5 md:p-3 p-1.5">
        <div :style="'color: ' + bucket.Color" class="items-start md:text-2xl text-lg font-bold">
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
import { DateTime } from 'luxon';
import type { BucketTotalView } from "~~/shared/types/view/BucketTotalView";


const props = defineProps<{
  year: number,
  month: number
}>();

const startDate = computed(() => {
  return DateTime.fromObject({ year: props.year, month: props.month, day: 1 }).toISODate();
});

const endDate = computed(() => {
  return DateTime.fromObject({ year: props.year, month: props.month, day: 1 }).endOf("month").toISODate();
});

const daysInMonth = computed(() => {

  const totalDays = DateTime.fromObject({ year: props.year, month: props.month, day: 1 }).daysInMonth;

  if (DateTime.now().get('month') === props.month && DateTime.now().get('year') === props.year) {
    return DateTime.now().get('day');
  }

  return totalDays
});

const { run } = useApi();

const bucketTotals = asyncComputed(async () => {
  const response = await run(
    () => $fetch<BucketTotalView[]>("/api/bucket/totals?startDate=" + startDate.value + "&endDate=" + endDate.value),
    { errorTitle: "Couldn't load bucket totals" },
  );
  return (response ?? []).toSorted((a, b) => b.TotalDuration - a.TotalDuration);
});


</script>

<style>

</style>