<template>
  <div>
    <div v-if="flow.time_flows.id">
      {{ flow.time_buckets.code }} - {{ displayTime }}
    </div>
    <div v-else>
      <h1>No Current Flow</h1>
    </div>
  </div>
</template>

<script lang="ts" setup>
import { useTimestamp } from '@vueuse/core';

function formatTwoDigits(number: number) {
  return number.toString().padStart(2, '0');
}

const timeStamp = useTimestamp();

const flow = ref({
  time_flows: {
    id: null,
    user_id: null,
    time_bucket_id: null,
    start_time: 0,
    end_time: 0,
    description: null,
  },
  time_buckets: {
    id: null,
    user_id: null,
    name: null,
    code: null,
    color: null,
  },
})

const displayTime = computed(() => {
  const secondsDuration = timeStamp.value / 1000 - flow.value.time_flows.start_time;
  const hoursDuration = secondsDuration / 3600;
  const minutesDuration = secondsDuration / 60;
  const hours = Math.floor(hoursDuration);
  const minutes = Math.floor(minutesDuration % 60);
  const seconds = Math.floor(secondsDuration % 60);

  return `${hours}:${formatTwoDigits(minutes)}:${formatTwoDigits(seconds)}`;
})

onMounted(async () => {
  flow.value = await $fetch('/api/flow/current');
})

</script>

<style>

</style>