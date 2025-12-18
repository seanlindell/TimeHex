<template>
  <div class="rounded-lg shadow-lg p-6">
    <!-- Calendar Header -->

    <div class="flex items-center justify-around mb-6">
      <div class="text-4xl font-bold text-center" v-if="averagePercentage != null">
        Average Goal Completion: <span :style="'color: ' + getGradientColor(averagePercentage)">{{ averagePercentage.toFixed(2) }}%</span>
      </div>
    </div>

    <!-- Days of Week Header -->
    <div class="grid grid-cols-7 gap-1 mb-2">
      <div 
        v-for="day in dayNames" 
        :key="day"
        class="text-center text-lg font-medium py-2 hidden md:block"
      >
        {{ day }}
      </div>
    </div>

    <!-- Calendar Grid -->
    <div class="grid md:grid-cols-7 grid-cols-2 gap-1">
      <div
        v-for="date in calendarDays"
        :key="`${date.month}-${date.day}`"
        :class="[
          'min-h-40 p-2 border-3 rounded-lg transition-all',
          {
            'text-gray-400': !date.isCurrentMonth,
            'border-gray-200': date.isCurrentMonth && !date.isToday,
            'border-blue-300': date.isToday,
          }
        ]"
      >
        <div class="text-lg font-medium mb-1 hidden md:block">
          <ULink :to="`/day/${formatDateString(date)}`">{{ date.day }}</ULink>
        </div>
        
        <div class="text-xs space-y-1">
          <div v-if="!loading">
            <ClientOnly>
              <CalendarGridCell :date="date.date" :day-record="date.dayRecord" />
            </ClientOnly>
          </div>
          <div v-else>
            <USkeleton class="h-20" />
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script lang="ts" setup>
import { ref, computed } from 'vue'
import type { dayRecordType } from '~/types/dayRecord.interface';
import { computedAsync } from '@vueuse/core';
import { DateTime } from 'luxon';

type dayDataType = {
  date: DateTime;
  day: number;
  month: number;
  year: number;
  isCurrentMonth: boolean;
  isToday: boolean;
  dayRecord?: dayRecordType;
}

const props = defineProps<{
  month: number,
  year: number
}>();

// Reactive state
const today = DateTime.now(); // TODO: This should be in the user's saved timezone

const loading = ref(false);

const startDate = computed(() => {
  const firstOfMonth = DateTime.fromObject({ year: props.year, month: props.month, day: 1 });
  const dayOfWeek = firstOfMonth.weekday;
  const daysToSubtract = dayOfWeek === 7 ? 7 : dayOfWeek;
  return firstOfMonth.minus({ days: daysToSubtract });
});

const totalDays = computed(() => {
  const daysInMonth = DateTime.fromObject({ year: props.year, month: props.month, day: 1 }).daysInMonth;
  const startDayOfWeek = DateTime.fromObject({ year: props.year, month: props.month, day: 1 }).localWeekday - 1;

  return Math.ceil(((daysInMonth ?? 31) + startDayOfWeek) / 7) * 7;
});

const endDate = computed(() => {
  return startDate.value.plus({ days: totalDays.value });
});

const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const formatDateString = (dateObj: dayDataType) => {
  return `${dateObj.year}-${String(dateObj.month).padStart(2, '0')}-${String(dateObj.day).padStart(2, '0')}`;
};

const dayRecords = computedAsync(async () => {
  const start = startDate.value.toISODate();
  const end = endDate.value.toISODate();

  const results = await $fetch<dayRecordType[]>("/api/record/days?startDate=" + start + "&endDate=" + end);

  return results;
},
new Array<dayRecordType>(42),
loading);

// Computed properties
const calendarDays = computed(() => {
  const year = props.year;
  const month = props.month;
  
  // First day of the month
  // const firstDay = new Date(year, month, 1);
  
  // // Start from the Sunday before the first day of the month
  // const startDate = new Date(firstDay);
  // startDate.setDate(startDate.getDate() - firstDay.getDay());
  
  const days = new Array<dayDataType>();
  var currentDate = startDate.value;

  const currentDayRecords = dayRecords.value;
  
  for (let i = 0; i < totalDays.value; i++) {
    const isCurrentMonth = currentDate.get('month') === month && currentDate.get('year') === year;
    const isToday = isSameDay(currentDate, today);
    
    const dayRecord = currentDayRecords != null && ((currentDayRecords.length ?? -1) >= i) ? currentDayRecords[i] : undefined

    days.push({
      date: DateTime.fromObject({ year: currentDate.get('year'), month: currentDate.get('month'), day: currentDate.get('day') }),
      day: currentDate.get('day'),
      month: currentDate.get('month'),
      year: currentDate.get('year'),
      dayRecord: dayRecord,
      isCurrentMonth,
      isToday,
    });
    
    currentDate = currentDate.plus({ days: 1 });
  }
  
  return days;
})

const averagePercentage = computed(() => {
  if (calendarDays.value.length === 0 || loading.value) return null;
  let totalPercentage = 0;
  let totalDays = 0;
  for (const day of calendarDays.value) {
    if (day.dayRecord?.totalPercentage != null && day.month === (props.month)) {
      totalPercentage += day.dayRecord.totalPercentage;
      totalDays++;
    }
  }
  if (totalDays === 0) return null;
  return totalPercentage / totalDays;
});

const isSameDay = (date1: DateTime, date2: DateTime) => {
  return date1.get('day') === date2.get('day') &&
         date1.get('month') === date2.get('month') &&
         date1.get('year') === date2.get('year');
};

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