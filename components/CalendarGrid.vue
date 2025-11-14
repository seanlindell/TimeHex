<template>
  <div class="rounded-lg shadow-lg p-6">
    <!-- Calendar Header -->
    <div class="flex items-center justify-between mb-6">
      <button 
        @click="previousMonth"
        class="p-2 hover:bg-gray-600 rounded-full transition-colors cursor-pointer"
      >
        <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 19l-7-7 7-7" />
        </svg>
      </button>
      
      <div class="text-xl font-semibold flex items-center flex-col">
        {{ monthNames[currentMonth] }} {{ currentYear }} 
        <div class="text-sm" v-if="averagePercentage != null">
          Average: {{ averagePercentage.toFixed(2) }}%
        </div>
      </div>
      
      <button 
        @click="nextMonth"
        class="p-2 hover:bg-gray-600 rounded-full transition-colors cursor-pointer"
      >
        <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7" />
        </svg>
      </button>
    </div>

    <!-- Days of Week Header -->
    <div class="grid grid-cols-7 gap-1 mb-2">
      <div 
        v-for="day in dayNames" 
        :key="day"
        class="text-center text-lg font-medium py-2"
      >
        {{ day }}
      </div>
    </div>

    <!-- Calendar Grid -->
    <div class="grid grid-cols-7 gap-1">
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
            <div class="text-lg font-medium mb-1">
              <ULink :to="`/day/${formatDateString(date)}`">{{ date.day }}</ULink>
            </div>
            
            <!-- Content area for your data -->
            <div class="text-xs space-y-1">
              <slot 
                :date="date" 
                :dateString="formatDateString(date)"
                >
                  <div v-if="!loading">

                    <ClientOnly>
                      <CalendarGridCell :date="formatDateString(date)" :day-record="date.dayRecord" />
                    </ClientOnly>
                  </div>
                  <div v-else>
                    <USkeleton class="h-20" />
                  </div>
              </slot>
            </div>
        <!-- Date number -->
      </div>
    </div>
  </div>
</template>

<script lang="ts" setup>
import { ref, computed } from 'vue'
import type { dayRecordType } from '~/types/dayRecord.interface';
import { computedAsync } from '@vueuse/core';

type dayDataType = {
  date: Date;
  day: number;
  month: number;
  year: number;
  isCurrentMonth: boolean;
  isToday: boolean;
  dayRecord?: dayRecordType;
}

// Props
const props = defineProps({
  userData: {
    type: Object,
    default: () => ({})
  },
  initialMonth: {
    type: Number,
    default: () => new Date().getMonth()
  },
  initialYear: {
    type: Number,
    default: () => new Date().getFullYear()
  }
})

// Emits
const emit = defineEmits(['monthChange'])

// Reactive state
const today = new Date();
const currentMonth = ref(props.initialMonth);
const currentYear = ref(props.initialYear);
const loading = ref(false);

const startDate = computed(() => {
  // Create a date for the first day of the month
  const firstDayOfMonth = new Date(currentYear.value, currentMonth.value, 1);
  
  // Get the day of the week (0 = Sunday, 6 = Saturday)
  const dayOfWeek = firstDayOfMonth.getDay();
  
  // Calculate the Sunday before (or on) the first day
  const daysToSubtract = dayOfWeek;
  const sunday = new Date(firstDayOfMonth);
  sunday.setDate(firstDayOfMonth.getDate() - daysToSubtract);
  
  return sunday;
});

const endDate = computed(() => {
  // Get the start date and add 42 days
  const end = new Date(startDate.value);
  end.setDate(end.getDate() + 42);
  
  return end;
});

// Constants
const monthNames = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const formatDateString = (dateObj: dayDataType) => {
  return `${dateObj.year}-${String(dateObj.month + 1).padStart(2, '0')}-${String(dateObj.day).padStart(2, '0')}`;
}

const formatDateObjectString = (dateObj: Date) => {
  return `${dateObj.getFullYear()}-${String(dateObj.getMonth() + 1).padStart(2, '0')}-${String(dateObj.getDate()).padStart(2, '0')}`;
}

//const { data } = await useFetch<dayRecordType[]>("/api/record/days?startDate=" + formatDateObjectString(startDate.value) + "&endDate=" + formatDateObjectString(endDate.value));

const dayRecords = computedAsync(async () => {
  const start = formatDateObjectString(startDate.value);
  const end = formatDateObjectString(endDate.value);

  const results = await $fetch<dayRecordType[]>("/api/record/days?startDate=" + start + "&endDate=" + end);

  return results;
},
new Array<dayRecordType>(42),
loading);

// Computed properties
const calendarDays = computed(() => {
  const year = currentYear.value;
  const month = currentMonth.value;
  
  // First day of the month
  // const firstDay = new Date(year, month, 1);
  
  // // Start from the Sunday before the first day of the month
  // const startDate = new Date(firstDay);
  // startDate.setDate(startDate.getDate() - firstDay.getDay());
  
  // Generate 42 days (6 weeks)
  const days = new Array<dayDataType>()
  const currentDate = new Date(startDate.value);

  const currentDayRecords = dayRecords.value;
  
  for (let i = 0; i < 42; i++) {
    const isCurrentMonth = currentDate.getMonth() === month && currentDate.getFullYear() === year;
    const isToday = isSameDay(currentDate, today);
    
    const dayRecord = currentDayRecords != null && ((currentDayRecords.length ?? -1) >= i) ? currentDayRecords[i] : undefined

    days.push({
      date: new Date(currentDate),
      day: currentDate.getDate(),
      month: currentDate.getMonth(),
      year: currentDate.getFullYear(),
      dayRecord: dayRecord,
      isCurrentMonth,
      isToday,
    });
    
    currentDate.setDate(currentDate.getDate() + 1);
  }
  
  return days
})

const averagePercentage = computed(() => {
  if (calendarDays.value.length === 0 || loading.value) return null;
  let totalPercentage = 0;
  let totalDays = 0;
  for (const day of calendarDays.value) {
    if (day.dayRecord?.totalPercentage != null && day.month === currentMonth.value) {
      totalPercentage += day.dayRecord.totalPercentage;
      totalDays++;
    }
  }
  if (totalDays === 0) return null;
  return totalPercentage / totalDays;
})

// Helper functions
const isSameDay = (date1: Date, date2: Date) => {
  return date1.getDate() === date2.getDate() &&
         date1.getMonth() === date2.getMonth() &&
         date1.getFullYear() === date2.getFullYear();
}


// Event handlers
const previousMonth = () => {
  if (currentMonth.value === 0) {
    currentMonth.value = 11;
    currentYear.value--;
  } else {
    currentMonth.value--;
  }
  emit('monthChange', { month: currentMonth.value, year: currentYear.value });
}

const nextMonth = () => {
  if (currentMonth.value === 11) {
    currentMonth.value = 0;
    currentYear.value++;
  } else {
    currentMonth.value++;
  }
  emit('monthChange', { month: currentMonth.value, year: currentYear.value });
}
</script>