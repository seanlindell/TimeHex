<template>
	<div ref="root">
		<div class="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 mb-4">
			<p v-if="averagePercentage != null" class="flex flex-wrap items-center gap-x-2.5 gap-y-1 sm:text-lg text-muted">
				<span>Average Goal Completion:{{ " " }}</span>
				<DayCompletion :percentage="averagePercentage" :variant="style" summary />
			</p>
			<!-- A narrow cell has no room for each goal's time, so a narrow calendar gets a second view that does. -->
			<UFieldGroup v-if="!isWide" role="group" aria-label="Calendar view" class="ml-auto">
				<UButton
					v-for="option in views"
					:key="option.value"
					:icon="option.icon"
					:label="option.label"
					:aria-pressed="view === option.value"
					color="neutral"
					:variant="view === option.value ? 'subtle' : 'outline'"
					class="cursor-pointer"
					@click="view = option.value"
				/>
			</UFieldGroup>
		</div>

		<ul v-if="!isWide && view === 'days'" class="divide-y divide-default border-t border-default">
			<template v-if="loading"><li v-for="row in 7" :key="row" class="py-3"><USkeleton class="h-24" /></li></template>
			<template v-else>
			<li v-for="date in listedDays" :key="date.iso">
				<NuxtLink
					:to="`/day/${date.iso}`"
					class="relative overflow-hidden grid sm:grid-cols-[11rem_minmax(0,1fr)] gap-x-6 gap-y-2 py-3 px-2 -mx-2 hover:bg-elevated focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
					:style="dayCellTint(style, date.dayRecord?.totalPercentage)"
				>
					<DayCellChrome v-if="style !== 'corner_dot'" :variant="style" :percentage="date.dayRecord!.totalPercentage!" />
					<div class="flex items-center justify-between sm:items-start sm:justify-start sm:flex-col gap-2">
						<span class="font-bold" :class="date.isToday ? 'text-primary' : 'text-highlighted'">{{ date.date.toFormat("ccc, LLL d") }}</span>{{ " " }}
						<!-- A dot in the corner would sit on the number here, so it goes beside it. -->
						<DayCompletion :percentage="date.dayRecord!.totalPercentage!" :variant="style === 'corner_dot' ? 'dot' : style" />
					</div>
					<CalendarGoals :goals="date.dayRecord!.goalStatuses" :in-progress="date.isToday" class="grid grid-cols-2 gap-x-5 gap-y-1 text-sm" />
				</NuxtLink>
			</li>
			<li v-if="listedDays.length === 0" class="py-6 text-center text-muted">No scored days in this month.</li>
			</template>
		</ul>

		<template v-else>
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
					'relative overflow-hidden flex flex-col min-w-0 border-2 transition-colors motion-reduce:transition-none hover:bg-elevated cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
					isWide ? 'min-h-40 p-2.5 rounded-xl' : 'min-h-20 p-1 rounded-lg',
					date.isToday ? 'border-primary' : date.isCurrentMonth ? 'border-accented' : 'border-transparent bg-(--th-shell)',
				]"
				:style="dayCellTint(style, date.dayRecord?.totalPercentage)"
			>
				<DayCellChrome v-if="date.dayRecord?.totalPercentage != null" :variant="style" :percentage="date.dayRecord.totalPercentage" />
				<span class="sr-only">{{ date.date.toFormat("cccc, LLLL d, yyyy") }}</span>
				<div
					class="font-bold leading-none tabular-nums"
					:class="[
						isWide ? 'text-base' : 'text-xs absolute top-1 left-1',
						date.isToday ? ['grid place-items-center -m-0.5 rounded-full bg-primary text-inverted', isWide ? 'w-7 h-7 -mb-2' : 'w-5 h-5'] : date.isCurrentMonth ? 'pt-0.5 pl-0.5 text-highlighted' : 'pt-0.5 pl-0.5 text-muted',
					]"
					aria-hidden="true"
				>{{ date.day }}</div>
				<USkeleton v-if="loading" :class="isWide ? 'mt-2 h-20' : 'my-auto h-6'" />
				<CalendarGridCell v-else :day-record="date.dayRecord" :variant="style" :in-progress="date.isToday" :compact="!isWide" class="flex-1" />
			</NuxtLink>
		</div>
		<p v-if="!isWide" class="flex flex-wrap items-center gap-x-4 gap-y-1 mt-3 text-xs text-muted" aria-hidden="true">
			<span v-for="mark in legend" :key="mark.label" class="flex items-center gap-1.5"><GoalDot color="var(--ui-text-muted)" :mark="mark.mark" />{{ mark.label }}</span>
		</p>
		</template>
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
// A narrow cell has room for the score but not for each goal's time. The open sidebar takes width too, so measure
// the calendar itself, in the page's ClientOnly; seven cells hold a four-letter code, a time and a mark from 55rem.
const root = useTemplateRef<HTMLElement>("root");
const { width } = useElementSize(root);
const isWide = computed(() => width.value > 0 && width.value >= 55 * parseFloat(getComputedStyle(document.documentElement).fontSize));
const view = ref<"month" | "days">("month");
const views = [
	{ value: "month", label: "Month", icon: "i-lucide-calendar-days" },
	{ value: "days", label: "Days", icon: "i-lucide-list" },
] as const;
const legend = [
	{ mark: "✅", label: "Goal met" },
	{ mark: "❌", label: "Missed" },
	{ mark: "—", label: "In progress" },
] as const;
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

// The days with something to read, oldest first like the grid.
const listedDays = computed(() => calendarDays.value.filter((date) => date.isCurrentMonth && date.dayRecord?.totalPercentage != null));

// Today's partial score stays out until the day closes (#290).
const averagePercentage = computed(() => {
  if (calendarDays.value.length === 0 || loading.value) return null;
  return monthAveragePercentage(calendarDays.value, props.month);
});

</script>
