<template>
  <div v-if="bucketTotals != null" class="flex gap-2 flex-wrap justify-center">
    <div v-for="bucket in bucketTotals">
      <div :style="{ 'border-color': bucket.color ?? '#FFFFFF' }" class="flex flex-col gap-0.5 rounded-xl border-3 md:m-2 m-0.5 md:p-3 p-1.5">
        <div :style="'color: ' + bucket.color" class="items-start md:text-2xl text-xl font-bold">
          {{ bucket.name }}
        </div>

        <div class="flex flex-col align-baseline">
          <div><span class="font-bold md:text-2xl">{{ Math.round(bucket.totalDuration / ( 3600 )) }}</span> Hours Total</div>
          <div><span class="font-bold md:text-2xl">{{ (bucket.totalDuration / ( 3600 * (daysInMonth ?? 30 ))).toFixed(1) }}</span> Hours Average</div>
        </div>
      </div>
    </div>
  </div>
</template>

<script lang="ts" setup>
import { DateTime } from 'luxon';
import type { bucketTotalType } from '~/types/bucketTotal.interface';


const props = defineProps<{
  year: number,
  month: number
}>();

var startDate = computed(() => {
  return DateTime.fromObject({ year: props.year, month: props.month, day: 1 }).toISODate();
});

var endDate = computed(() => {
  return DateTime.fromObject({ year: props.year, month: props.month, day: 1 }).endOf("month").toISODate();
});

var daysInMonth = computed(() => {

  const totalDays = DateTime.fromObject({ year: props.year, month: props.month, day: 1 }).daysInMonth;

  if (DateTime.now().get('month') === props.month && DateTime.now().get('year') === props.year) {
    return DateTime.now().get('day');
  }

  return totalDays
});

const bucketTotals = asyncComputed(async () => {
  const response = await $fetch<bucketTotalType[]>("/api/bucket/totals?startDate=" + startDate.value + "&endDate=" + endDate.value);
  return response.toSorted((a, b) => b.totalDuration - a.totalDuration);
});


</script>

<style>

</style>