<template>
  <div class="block md:hidden m-1 text-center font-bold text-2xl">
    <ULink :to="`/day/${date.toISODate()}`">{{ date.toFormat("EEE, MMM d") }}</ULink>
  </div>
  <div v-if="dayRecord?.totalPercentage != null" class="flex flex-col justify-center items-center gap-2">
    <span :style="'color: ' + getGradientColor(dayRecord?.totalPercentage ?? 0)" class="text-lg font-bold text-center">
      {{ dayRecord?.totalPercentage.toFixed(2) }}%
    </span>
    <v-for v-if="dayRecord?.goalStatuses" v-for="goal in dayRecord.goalStatuses" :key="goal.name">
      <span class="text-xs font-bold" :style="'color: ' + goal.color">
        {{ goal.code }} - {{ formatDuration(goal.duration) }}: {{ getGoalStatus(goal) }}
      </span>
    </v-for>
  </div>
</template>

<script lang="ts" setup>
import type { DateTime } from 'luxon';
import { type dayRecordType } from '~/types/dayRecord.interface';

const props = defineProps<{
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

function getGradientColor(value: number) {
  // Clamp value between 0 and 100
  const clampedValue = Math.max(0, Math.min(100, value));
  
  // Define color stops: red -> orange -> yellow -> green -> teal
  const stops = [
    { pos: 0, r: 255, g: 0, b: 0 },      // Red
    { pos: 25, r: 255, g: 165, b: 0 },   // Orange
    { pos: 50, r: 255, g: 255, b: 0 },   // Yellow
    { pos: 75, r: 0, g: 255, b: 0 },     // Green
    { pos: 100, r: 45, g: 237, b: 255 }   // Teal
  ];
  
  // Find the two color stops to interpolate between
  let lowerStop = stops[0];
  let upperStop = stops[stops.length - 1];
  
  for (let i = 0; i < stops.length - 1; i++) {
    if (clampedValue >= stops[i].pos && clampedValue <= stops[i + 1].pos) {
      lowerStop = stops[i];
      upperStop = stops[i + 1];
      break;
    }
  }
  
  // Calculate interpolation factor
  const range = upperStop.pos - lowerStop.pos;
  const factor = range === 0 ? 0 : (clampedValue - lowerStop.pos) / range;
  
  // Interpolate RGB values
  const r = Math.round(lowerStop.r + (upperStop.r - lowerStop.r) * factor);
  const g = Math.round(lowerStop.g + (upperStop.g - lowerStop.g) * factor);
  const b = Math.round(lowerStop.b + (upperStop.b - lowerStop.b) * factor);
  
  // Convert to hex
  const toHex = (n: number) => n.toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}
</script>

<style>

</style>