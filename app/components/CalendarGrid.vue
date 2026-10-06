<template>
  <div>
    <div class="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
      <p class="text-sm text-muted">Each day's share of its goals, and the buckets it was made of. Click a day to open it.</p>
      <div v-if="averagePercentage != null" class="flex items-center gap-3">
        <span class="text-sm text-muted">Average</span>
        <DayCompletion :percentage="averagePercentage" :variant="style" summary />
      </div>
    </div>

    <!-- Days of Week Header -->
    <div class="mt-4 hidden md:grid grid-cols-7 gap-1.5">
      <div
        v-for="day in dayNames"
        :key="day"
        class="px-2 pb-1 text-xs font-medium text-muted"
      >
        {{ day }}
      </div>
    </div>

    <!-- Calendar Grid -->
    <div class="mt-2 grid grid-cols-1 md:grid-cols-7 gap-1.5">
      <NuxtLink
        v-for="date in calendarDays"
        :key="`${date.month}-${date.day}`"
        :to="`/day/${formatDateString(date)}`"
        :class="[
          'relative overflow-hidden block min-h-20 md:min-h-28 rounded-md border bg-default p-2 transition-colors motion-reduce:transition-none hover:bg-elevated cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
          {
            'hidden md:block opacity-50': !date.isCurrentMonth,
            'border-default': !date.isToday,
            'border-primary': date.isToday,
          }
        ]"
        :style="cellChromeStyle(date.dayRecord?.totalPercentage)"
      >
        <template v-if="date.dayRecord?.totalPercentage != null">
          <div v-if="style === 'top_stripe'" class="absolute inset-x-0 top-0 h-1" :style="{ backgroundColor: completionColor(date.dayRecord.totalPercentage) }" aria-hidden="true" />
          <div v-else-if="style === 'left_rail'" class="absolute left-0 inset-y-0 w-1 bg-accented" aria-hidden="true">
            <div class="absolute bottom-0 inset-x-0" :style="{ height: `${date.dayRecord.totalPercentage}%`, backgroundColor: completionColor(date.dayRecord.totalPercentage) }" />
          </div>
          <div v-else-if="style === 'corner_dot'" class="absolute top-2 right-2 rounded-full" :style="{ width: '8px', height: '8px', backgroundColor: completionColor(date.dayRecord.totalPercentage) }" aria-hidden="true" />
        </template>
        <span class="sr-only">{{ date.date.toFormat("cccc, LLLL d, yyyy") }}</span>
        <div class="hidden md:flex items-center" aria-hidden="true">
          <span :class="['inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-xs font-semibold tabular-nums', date.isToday ? 'bg-primary text-inverted' : 'text-muted']">{{ date.day }}</span>
        </div>

        <div class="mt-1">
          <div v-if="!loading">
            <ClientOnly>
              <CalendarGridCell :date="date.date" :day-record="date.dayRecord" :variant="style" :is-today="date.isToday" :composition="compositionByDay.get(formatDateString(date)) ?? []" />
            </ClientOnly>
          </div>
          <div v-else>
            <USkeleton class="h-12" />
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
import type { QueryResultView } from '~~/shared/types/view/QueryResultView';
import type { DayBucketShare } from '~/components/CalendarGridCell.vue';

// The styles that colour the cell itself rather than the number; see DayCompletion.
const { style, entryFillType } = useDayCompletionStyle();

function cellChromeStyle(percentage: number | null | undefined): Record<string, string> {
  if (percentage == null) return {};
  const colour = completionColor(percentage);
  const tint = `color-mix(in oklab, ${colour} 12%, var(--ui-bg))`;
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

// Computed, not a one-off const: the account timezone resolves asynchronously,
// so "today" has to re-evaluate once it lands or the highlight sticks to
// whatever the device clock said first.
const { now, fromObject } = useAccountTimezone();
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

// Every entry the grid could show, in one request: the query endpoint returns
// what ended inside a range, so the range is padded a day each side to catch
// the entries that cross the first and last midnight.
const DAY_SECONDS = 24 * 60 * 60;

const monthEntries = computedAsync(async () => {
  const start = fromObject({ year: startDate.value.year, month: startDate.value.month, day: startDate.value.day }).startOf('day').toSeconds();
  const end = fromObject({ year: endDate.value.year, month: endDate.value.month, day: endDate.value.day }).startOf('day').toSeconds();

  const result = await run(
    () => $fetch<QueryResultView>("/api/query/custom", {
      params: { start: start - DAY_SECONDS, end: end + DAY_SECONDS, minDuration: 0, maxDuration: 31 * DAY_SECONDS },
    }),
    { errorTitle: "Couldn't load the month's entries" },
  );

  return result?.Query ?? [];
}, []);

/**
 * Each day's tracked time by bucket, largest first, keyed by `yyyy-MM-dd`.
 *
 * Which day an entry belongs to follows the account's setting, the same way
 * the server decides it for the day page: the day it ends in (the default),
 * the day it starts in, or split across the days it touches.
 */
const compositionByDay = computed(() => {
  const result = new Map<string, DayBucketShare[]>();
  const fillType = entryFillType.value;

  for (const day of calendarDays.value) {
    const dayStart = fromObject({ year: day.year, month: day.month, day: day.day }).startOf('day');
    const start = dayStart.toSeconds();
    const end = dayStart.plus({ days: 1 }).startOf('day').toSeconds();

    const shares = new Map<string, DayBucketShare>();
    for (const entry of monthEntries.value) {
      let seconds = 0;
      if (fillType === "split_time") seconds = Math.min(entry.EndTime, end) - Math.max(entry.StartTime, start);
      else if (fillType === "start_time") seconds = entry.StartTime >= start && entry.StartTime < end ? entry.EndTime - entry.StartTime : 0;
      else seconds = entry.EndTime > start && entry.EndTime <= end ? entry.EndTime - entry.StartTime : 0;
      if (seconds <= 0) continue;

      const key = entry.TimeBucketCode ?? entry.TimeBucketName ?? "";
      const share = shares.get(key);
      if (share) share.seconds += seconds;
      else shares.set(key, { key, name: entry.TimeBucketName ?? "No bucket", color: entry.TimeBucketColor ?? "var(--ui-text-dimmed)", seconds });
    }

    if (shares.size > 0) result.set(formatDateString(day), [...shares.values()].sort((a, b) => b.seconds - a.seconds));
  }

  return result;
});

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
