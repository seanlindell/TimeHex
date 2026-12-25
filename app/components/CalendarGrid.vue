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
        :key="date.iso"
        :to="`/day/${date.iso}`"
        prefetch-on="interaction"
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
              <CalendarGridCell :date="date.date" :day-record="date.dayRecord" :variant="style" :in-progress="date.isToday" />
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

const props = defineProps<{
  month: number,
  year: number
}>();

const { todayDateString, timezone } = useAccountTimezone();
const { run } = useApi();
const loading = ref(false);
const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// The range API returns one record per Gregorian label, including skipped
// dates. Walk those labels in UTC so a browser transition cannot omit a cell.
const dates = computed(() => {
  const first = DateTime.utc(props.year, props.month, 1);
  const leading = first.weekday % 7;
  const count = Math.ceil(((first.daysInMonth ?? 31) + leading) / 7) * 7;
  return Array.from({ length: count }, (_, index) => first.plus({ days: index - leading }));
});

const refreshed = useDataRefreshSignal();
const dayRecords = computedAsync(async () => {
  void refreshed.value;
  // A move can change the day bounds without changing today’s label.
  void timezone.value;
  const range = dates.value;
  const results = await run(
    () => $fetch<dayRecordType[]>("/api/record/days", {
      query: { startDate: range[0]!.toISODate(), endDate: range.at(-1)!.toISODate() },
    }),
    { errorTitle: "Couldn't load calendar" },
  );

  // Bind the positional response to its requested dates before rendering.
  if (results?.length !== range.length) return new Map<string, dayRecordType>();
  return new Map(range.map((date, index) => [date.toISODate()!, results[index]!]));
}, new Map<string, dayRecordType>(), { evaluating: loading, flush: 'pre' });

const calendarDays = computed(() => dates.value.map(date => {
  const iso = date.toISODate()!;
  return {
    date, iso, day: date.day, month: date.month,
    dayRecord: dayRecords.value.get(iso),
    isCurrentMonth: date.month === props.month,
    isToday: iso === todayDateString.value,
  };
}));

// Today's partial score stays out until the day closes (#290).
const averagePercentage = computed(() => {
  if (calendarDays.value.length === 0 || loading.value) return null;
  return monthAveragePercentage(calendarDays.value, props.month);
});

</script>
