<template>
	<div>
		<p v-if="averagePercentage != null" class="flex flex-wrap items-center gap-x-3 gap-y-2 mb-4 text-lg text-muted">
			<span>Average Goal Completion:{{ " " }}</span>
			<DayCompletion :percentage="averagePercentage" :variant="style" summary />
		</p>

		<div class="grid grid-cols-7 gap-1 sm:gap-1.5 mb-1.5" aria-hidden="true">
			<div v-for="day in dayNames" :key="day" class="text-center text-xs sm:text-sm font-semibold text-muted">
				{{ day.charAt(0) }}<span class="hidden sm:inline">{{ day.slice(1) }}</span>
			</div>
		</div>

		<div class="grid grid-cols-7 gap-1 sm:gap-1.5">
			<NuxtLink
				v-for="date in calendarDays"
				:key="date.iso"
				:to="`/day/${date.iso}`"
				:class="[
					'relative overflow-hidden flex flex-col min-w-0 min-h-20 lg:min-h-40 p-1 lg:p-2.5 border-2 rounded-lg lg:rounded-xl transition-colors motion-reduce:transition-none hover:bg-elevated cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
					date.isToday ? 'border-primary' : date.isCurrentMonth ? 'border-accented' : 'border-transparent bg-(--th-shell)',
				]"
				:style="dayCellTint(style, date.dayRecord?.totalPercentage)"
			>
				<DayCellChrome v-if="date.dayRecord?.totalPercentage != null" :variant="style" :percentage="date.dayRecord.totalPercentage" />
				<span class="sr-only">{{ date.date.toFormat("cccc, LLLL d, yyyy") }}</span>
				<div
					class="text-xs lg:text-base font-semibold leading-none pt-0.5 pl-0.5 tabular-nums"
					:class="date.isToday ? 'text-primary' : date.isCurrentMonth ? 'text-highlighted' : 'text-muted'"
					aria-hidden="true"
				>{{ date.day }}</div>
				<USkeleton v-if="loading" class="h-6 lg:h-20 mt-2" />
				<CalendarGridCell v-else :day-record="date.dayRecord" :variant="style" :in-progress="date.isToday" :compact="!isWide" class="flex-1" />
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

const props = defineProps<{
  month: number,
  year: number
}>();

const { todayDateString, timezone } = useAccountTimezone();
const { run } = useApi();
const loading = ref(false);
// Read only here, inside the page's ClientOnly: a narrow cell has room for the score but not for each goal's time.
const isWide = useMediaQuery("(min-width: 64rem)");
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
