<template>
  <div class="rounded-lg shadow-lg p-6">
    <!-- Calendar Header -->

    <div class="flex items-center justify-around mb-6">
      <div v-if="averagePercentage != null" class="flex flex-wrap items-center justify-center gap-x-3 gap-y-2 text-4xl font-bold text-center">
        Average Goal Completion:
        <DayCompletion :percentage="averagePercentage" :variant="style" summary />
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
      <NuxtLink
        v-for="date in calendarDays"
        :key="`${date.month}-${date.day}`"
        :to="`/day/${formatDateString(date)}`"
        :class="[
          'relative overflow-hidden block min-h-40 p-2 border-3 rounded-lg transition-all motion-reduce:transition-none hover:bg-elevated cursor-pointer duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
          {
            'text-muted': !date.isCurrentMonth,
            'border-gray-200': date.isCurrentMonth && !date.isToday,
            'border-blue-300': date.isToday,
          }
        ]"
        :style="cellChromeStyle(date.dayRecord?.totalPercentage)"
      >
        <template v-if="date.dayRecord?.totalPercentage != null">
          <div v-if="style === 'top_stripe'" class="absolute inset-x-0 top-0 h-1.5" :style="{ backgroundColor: getGradientColor(date.dayRecord.totalPercentage) }" aria-hidden="true" />
          <div v-else-if="style === 'left_rail'" class="absolute left-0 inset-y-0 w-1.5 bg-accented" aria-hidden="true">
            <div class="absolute bottom-0 inset-x-0" :style="{ height: `${date.dayRecord.totalPercentage}%`, backgroundColor: getGradientColor(date.dayRecord.totalPercentage) }" />
          </div>
          <div v-else-if="style === 'corner_dot'" class="absolute top-2 right-2 rounded-full" :style="{ width: '12px', height: '12px', backgroundColor: getGradientColor(date.dayRecord.totalPercentage) }" aria-hidden="true" />
        </template>
        <span class="sr-only">{{ date.date.toFormat("cccc, LLLL d, yyyy") }}</span>
        <div class="text-lg font-medium mb-1 hidden md:block" aria-hidden="true">{{ date.day }}</div>
        
        <div class="text-xs space-y-1">
          <div v-if="!loading">
            <ClientOnly>
              <CalendarGridCell :date="date.date" :day-record="date.dayRecord" :variant="style" />
            </ClientOnly>
          </div>
          <div v-else>
            <USkeleton class="h-20" />
          </div>
        </div>
      </NuxtLink>
    </div>
  </div>
</template>

<script lang="ts" setup>
import { ref, computed } from 'vue'
import { computedAsync } from '@vueuse/core';
import { DateTime } from 'luxon';

// The styles that colour the cell itself rather than the number; see DayCompletion.
const { style } = useDayCompletionStyle();

function cellChromeStyle(percentage: number | null | undefined): Record<string, string> {
  if (percentage == null) return {};
  const colour = getGradientColor(percentage);
  const tint = `color-mix(in oklab, ${colour} 12%, transparent)`;
  if (style.value === "tint") return { backgroundColor: tint };
  if (style.value === "tint_border") return { backgroundColor: tint, borderColor: colour };
  return {};
}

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
// Computed, not a one-off const: the account timezone resolves asynchronously,
// so "today" has to re-evaluate once it lands or the highlight sticks to
// whatever the device clock said first.
const { now } = useAccountTimezone();
const today = computed(() => now());

const { run } = useApi();

const loading = ref(false);

const startDate = computed(() => {
  const firstOfMonth = DateTime.fromObject({ year: props.year, month: props.month, day: 1 });
  const dayOfWeek = firstOfMonth.weekday;
  const daysToSubtract = dayOfWeek === 7 ? 0 : dayOfWeek;
  return firstOfMonth.minus({ days: daysToSubtract });
});

const totalDays = computed(() => {
  const daysInMonth = DateTime.fromObject({ year: props.year, month: props.month, day: 1 }).daysInMonth;
  const startDayOfWeek = (DateTime.fromObject({ year: props.year, month: props.month, day: 1 }).weekday) % 7;

  return Math.ceil(((daysInMonth ?? 31) + startDayOfWeek) / 7) * 7;
});

const endDate = computed(() => {
  return startDate.value.plus({ days: totalDays.value });
});

const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const formatDateString = (dateObj: dayDataType) => {
  return `${dateObj.year}-${String(dateObj.month).padStart(2, '0')}-${String(dateObj.day).padStart(2, '0')}`;
};

const refreshed = useDataRefreshSignal();

const dayRecords = computedAsync(async () => {
  // Read before the request so a write over the page reruns it.
  void refreshed.value;
  const start = startDate.value.toISODate();
  const end = endDate.value.toISODate();

  const results = await run(
    () => $fetch<dayRecordType[]>("/api/record/days?startDate=" + start + "&endDate=" + end),
    { errorTitle: "Couldn't load calendar" },
  );

  return results ?? new Array<dayRecordType>(42);
},
new Array<dayRecordType>(42),
// VueUse 14 made `sync` the default flush, which would fetch once per prop when
// a month step changes both year and month; `pre` batches them into one fetch.
{ evaluating: loading, flush: 'pre' });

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
  let currentDate = startDate.value;

  const currentDayRecords = dayRecords.value;
  
  for (let i = 0; i < totalDays.value; i++) {
    const isCurrentMonth = currentDate.get('month') === month && currentDate.get('year') === year;
    const isToday = isSameDay(currentDate, today.value);
    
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
</script>