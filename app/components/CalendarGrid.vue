<template>
	<div class="flex flex-col gap-3">
		<div v-if="averagePercentage != null" class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
			<span class="text-sm text-muted">Average completion</span>
			<DayCompletion :percentage="averagePercentage" :variant="style" summary />
		</div>

		<!-- Day-of-week heads, aligned with the seven columns below. -->
		<div class="grid grid-cols-7 gap-1" aria-hidden="true">
			<div v-for="day in dayNames" :key="day" class="text-center text-xs text-muted py-1">
				{{ day }}
			</div>
		</div>

		<!-- The heat grid: one cell per day, tinted by its completion. -->
		<div class="grid grid-cols-7 gap-1">
			<NuxtLink
				v-for="date in calendarDays"
				:key="`${date.month}-${date.day}`"
				:to="`/day/${formatDateString(date)}`"
				class="relative overflow-hidden flex flex-col justify-between min-h-16 sm:min-h-20 p-1.5 rounded-sm border transition-colors motion-reduce:transition-none hover:border-accented focus-ring"
				:class="[
					date.isCurrentMonth ? 'border-default' : 'border-transparent opacity-50',
					date.isToday ? 'ring-1 ring-primary border-primary' : '',
				]"
				:style="cellStyle(date.dayRecord?.totalPercentage)"
			>
				<template v-if="date.dayRecord?.totalPercentage != null">
					<div v-if="style === 'top_stripe'" class="absolute inset-x-0 top-0 h-0.5" :style="{ backgroundColor: getGradientColor(date.dayRecord.totalPercentage) }" aria-hidden="true" />
					<div v-else-if="style === 'left_rail'" class="absolute left-0 inset-y-0 w-0.5 bg-accented" aria-hidden="true">
						<div class="absolute bottom-0 inset-x-0" :style="{ height: `${date.dayRecord.totalPercentage}%`, backgroundColor: getGradientColor(date.dayRecord.totalPercentage) }" />
					</div>
					<div v-else-if="style === 'corner_dot'" class="absolute top-1.5 right-1.5 size-1.5 rounded-full" :style="{ backgroundColor: getGradientColor(date.dayRecord.totalPercentage) }" aria-hidden="true" />
				</template>

				<span class="sr-only">{{ date.date.toFormat("cccc, LLLL d, yyyy") }}{{ cellSummary(date.dayRecord) }}</span>

				<div class="flex items-start justify-between gap-1" aria-hidden="true">
					<span class="readout text-xs leading-none" :class="date.isToday ? 'text-primary font-semibold' : 'text-muted'">{{ date.day }}</span>
					<DayCompletion v-if="!loading && date.dayRecord?.totalPercentage != null" :percentage="date.dayRecord.totalPercentage" :variant="style" compact class="hidden sm:flex" />
				</div>

				<div v-if="!loading && date.dayRecord?.totalPercentage != null" class="flex flex-col gap-1" aria-hidden="true">
					<span class="readout text-xs leading-none text-highlighted sm:hidden">{{ Math.round(date.dayRecord.totalPercentage) }}%</span>
					<div class="flex flex-wrap gap-0.5">
						<UTooltip v-for="goal in date.dayRecord.goalStatuses" :key="goal.goalId ?? goal.name ?? ''" :text="goalTooltip(goal)">
							<span
								class="block size-1.5 rounded-[1px]"
								:style="{ backgroundColor: isGoalMet(goal) ? (goal.color ?? 'var(--cp-ok)') : 'var(--cp-alarm)' }"
							/>
						</UTooltip>
					</div>
				</div>
				<USkeleton v-else-if="loading" class="h-3 w-2/3" />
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
 * The heat tint: every cell with a record is washed with its completion
 * colour, a little for 0% and plainly for 100%, over the panel surface. The
 * tint styles the account can choose lean on it harder, and the bordered
 * one paints the line too.
 */
function cellStyle(percentage: number | null | undefined): Record<string, string> {
  if (percentage == null) return { backgroundColor: "var(--ui-bg-muted)" };
  const colour = getGradientColor(percentage);
  const strength = style.value === "tint" || style.value === "tint_border" ? 10 + percentage * 0.3 : 6 + percentage * 0.18;
  const tint = `color-mix(in oklab, ${colour} ${strength}%, var(--ui-bg-muted))`;
  if (style.value === "tint_border") return { backgroundColor: tint, borderColor: colour };
  return { backgroundColor: tint };
}

type GoalStatus = dayRecordType["goalStatuses"][number];

function isGoalMet(goal: GoalStatus): boolean {
  if (goal.min == null && goal.max == null) return true;
  if (goal.min != null && goal.duration < goal.min) return false;
  if (goal.max != null && goal.duration > goal.max) return false;
  return true;
}

function goalTooltip(goal: GoalStatus): string {
  const parts = [`${goal.code ?? goal.name}: ${formatDuration(goal.duration)}`, isGoalMet(goal) ? "met" : "missed"];
  if (goal.overrideId != null) parts.push(goal.overrideReason ?? "goal override");
  else if (goal.goalAddedUpdated) parts.push("goal added or updated this day");
  return parts.join(" — ");
}

/** The screen-reader text for a cell: the completion and each goal's outcome. */
function cellSummary(record: dayRecordType | undefined): string {
  if (record?.totalPercentage == null) return "";
  const goals = record.goalStatuses.map((goal) => goalTooltip(goal)).join("; ");
  return `. ${Math.round(record.totalPercentage)}% complete${goals ? `. ${goals}` : ""}`;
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
