<template>
  <div>
    <div class="flex flex-wrap items-center justify-between gap-3 mb-3">
      <h3 class="text-lg font-semibold text-highlighted">Calendar</h3>
      <div v-if="averagePercentage != null" class="inline-flex items-center gap-3 rounded-full border border-default bg-elevated px-4 h-10 text-sm">
        <span class="text-muted">Average completion</span>
        <DayCompletion :percentage="averagePercentage" :variant="style" summary compact />
      </div>
    </div>

    <!-- Days of Week Header -->
    <div class="hidden md:grid grid-cols-7 gap-2 mb-2">
      <div
        v-for="day in dayNames"
        :key="day"
        class="text-center text-xs font-medium text-muted py-1"
      >
        {{ day }}
      </div>
    </div>

    <!-- Calendar Grid -->
    <div class="grid md:grid-cols-7 grid-cols-2 gap-2">
      <NuxtLink
        v-for="date in calendarDays"
        :key="`${date.month}-${date.day}`"
        :to="`/day/${formatDateString(date)}`"
        :class="[
          'relative overflow-hidden block min-h-28 md:min-h-36 p-2.5 rounded-tile border transition-colors motion-reduce:transition-none hover:border-accented focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
          {
            'opacity-50': !date.isCurrentMonth,
            'border-default': !date.isToday,
            'border-primary border-2': date.isToday,
          }
        ]"
        :style="cellChromeStyle(date.dayRecord?.totalPercentage, date.isCurrentMonth)"
      >
        <template v-if="date.dayRecord?.totalPercentage != null">
          <div v-if="style === 'top_stripe'" class="absolute inset-x-0 top-0 h-1.5" :style="{ backgroundColor: getGradientColor(date.dayRecord.totalPercentage) }" aria-hidden="true" />
          <div v-else-if="style === 'left_rail'" class="absolute left-0 inset-y-0 w-1.5 bg-accented" aria-hidden="true">
            <div class="absolute bottom-0 inset-x-0" :style="{ height: `${date.dayRecord.totalPercentage}%`, backgroundColor: getGradientColor(date.dayRecord.totalPercentage) }" />
          </div>
          <div v-else-if="style === 'corner_dot'" class="absolute top-2.5 right-2.5 rounded-full" :style="{ width: '10px', height: '10px', backgroundColor: getGradientColor(date.dayRecord.totalPercentage) }" aria-hidden="true" />
        </template>
        <span class="sr-only">{{ date.date.toFormat("cccc, LLLL d, yyyy") }}</span>
        <div class="hidden md:flex items-center justify-between mb-1" aria-hidden="true">
          <span class="text-sm font-semibold tabular" :class="date.isToday ? 'text-primary' : 'text-default'">{{ date.day }}</span>
          <span v-if="date.isToday" class="text-[10px] font-medium text-primary">Today</span>
        </div>

        <div class="text-xs">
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

/**
 * Every cell is tinted by its completion: a faint wash of the brand green that
 * deepens with the percentage. The account's own cell-colouring styles (tint,
 * tinted border) use the completion gradient instead, since that is what the
 * setting promises.
 */
function cellChromeStyle(percentage: number | null | undefined, inMonth: boolean): Record<string, string> {
  if (percentage == null || !inMonth) return {};
  const colour = getGradientColor(percentage);
  const tint = `color-mix(in oklab, ${colour} 14%, var(--tiles-surface))`;
  if (style.value === "tint") return { backgroundColor: tint };
  if (style.value === "tint_border") return { backgroundColor: tint, borderColor: colour };
  const strength = 4 + Math.max(0, Math.min(100, percentage)) * 0.34;
  return { backgroundColor: `color-mix(in oklab, var(--tiles-brand) ${strength}%, var(--tiles-surface))` };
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

const dayRecords = computedAsync(async () => {
  const start = startDate.value.toISODate();
  const end = endDate.value.toISODate();

  const results = await run(
    () => $fetch<dayRecordType[]>("/api/record/days?startDate=" + start + "&endDate=" + end),
    { errorTitle: "Couldn't load calendar" },
  );

  return results ?? new Array<dayRecordType>(42);
},
new Array<dayRecordType>(42),
loading);

const calendarDays = computed(() => {
  const year = props.year;
  const month = props.month;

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
