<template>
  <Doughnut :data="data" :options="options" />
</template>

<script lang="ts" setup>
import { Chart as ChartJS, ArcElement, Tooltip, Legend } from 'chart.js';
import { Doughnut } from 'vue-chartjs';
import type { chartdata } from '~/types/chartdata.interface';

const { data } = defineProps<{ data: chartdata }>()

ChartJS.register(ArcElement, Tooltip, Legend);

const options = {
  responsive: true,
  maintainAspectRatio: false
}

</script>

<style>

</style>