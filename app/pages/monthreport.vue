<template>
	<div>
		<h1 class="sr-only">Month Report</h1>

		<ClientOnly>
			<div v-if="reportReady" class="space-y-6">
				<div class="flex items-center gap-1 -ml-2">
					<UButton color="neutral" variant="ghost" size="xl" icon="i-lucide-chevron-left" class="cursor-pointer rounded-xl" aria-label="Previous month" @click="previousMonth" />
					<!-- Fixed from sm up, so the arrows stay under the pointer while stepping through months of different lengths. -->
					<h2 class="display text-2xl sm:text-3xl xl:text-4xl text-highlighted sm:min-w-[11.5em] text-center">{{ monthNames[currentMonth - 1] }} {{ currentYear }}</h2>
					<UButton color="neutral" variant="ghost" size="xl" icon="i-lucide-chevron-right" class="cursor-pointer rounded-xl" aria-label="Next month" @click="nextMonth" />
				</div>

				<div class="grid gap-6 2xl:grid-cols-[minmax(0,1fr)_24rem] items-start">
					<section class="panel p-3 sm:p-5 min-w-0">
						<CollapsibleTitle v-model:open="calendarOpen" class="px-1 sm:px-0">Goal Completion Calendar</CollapsibleTitle>
						<UCollapsible :open="calendarOpen" :unmount-on-hide="false">
							<template #content>
								<CalendarGrid :month="currentMonth" :year="currentYear" class="pt-4" />
							</template>
						</UCollapsible>
					</section>

					<div class="grid gap-6 lg:grid-cols-2 2xl:grid-cols-1 items-start min-w-0">
						<section class="panel p-4 sm:p-5 min-w-0">
							<CollapsibleTitle v-model:open="summariesOpen">Bucket Summaries</CollapsibleTitle>
							<UCollapsible :open="summariesOpen" :unmount-on-hide="false">
								<template #content>
									<BucketTotalsList :year="currentYear" :month="currentMonth" class="pt-3" />
								</template>
							</UCollapsible>
						</section>

						<section class="panel p-4 sm:p-5 min-w-0">
							<CollapsibleTitle v-model:open="heatmapOpen">Hourly Activity Heatmap</CollapsibleTitle>
							<UCollapsible :open="heatmapOpen" :unmount-on-hide="false">
								<template #content>
									<HourlyHeatmap :start-date="heatmapStart" :end-date="heatmapEnd" :open="heatmapOpen" class="pt-3" />
								</template>
							</UCollapsible>
						</section>
					</div>
				</div>
			</div>
		</ClientOnly>
	</div>
</template>

<script lang="ts" setup>
import { monthRange } from '~~/shared/reports/monthRange';

// "This month" is the account's month, not the device's — see useAccountTimezone.
const { now, whenLoaded } = useAccountTimezone();

const currentMonth = ref(0);
const currentYear = ref(0);

// The account timezone loads asynchronously. Do not mount report children with
// the temporary zero values: they would request null date ranges before the
// real month is assigned on mount.
const reportReady = computed(() => currentMonth.value >= 1 && currentMonth.value <= 12 && currentYear.value >= 1);

// Resolve the initialized month into the inclusive ISO date range the heatmap takes.
const heatmapRange = computed(() => monthRange(currentYear.value, currentMonth.value));
const heatmapStart = computed(() => heatmapRange.value.startDate);
const heatmapEnd = computed(() => heatmapRange.value.endDate);

// Open by default, matching the dashboard's collapsible.
const summariesOpen = ref(true);
const calendarOpen = ref(true);

// Closed by default — the heatmap only fetches its data once expanded.
const heatmapOpen = ref(false);

const monthNames = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

useHead({
  title: () => (reportReady.value ? `Month Report — ${monthNames[currentMonth.value - 1]} ${currentYear.value}` : "Month Report"),
});

watch(currentMonth, (newValue: number) => {
	sessionStorage.setItem("monthlyReportCurrentMonth", newValue.toString());
});

watch(currentYear, (newValue: number) => {
	sessionStorage.setItem("monthlyReportCurrentYear", newValue.toString());
});

onMounted(async () => {
  // Seeding state (not re-deriving reactively), so wait for the account zone
  // before reading "now" — seeding the browser's answer early and correcting it
  // late would write the wrong month into sessionStorage. See useAccountTimezone.
  await whenLoaded();
  const today = now();

  const storedMonth = Number(sessionStorage.getItem("monthlyReportCurrentMonth"));
  const storedYear = Number(sessionStorage.getItem("monthlyReportCurrentYear"));

  currentMonth.value = Number.isInteger(storedMonth) && storedMonth >= 1 && storedMonth <= 12 ? storedMonth : today.get('month');
  currentYear.value = Number.isInteger(storedYear) && storedYear >= 1 && storedYear <= 9999 ? storedYear : today.get('year');
});

const previousMonth = () => {
  if (currentMonth.value === 1) {
    currentMonth.value = 12;
    currentYear.value--;
  } else {
    currentMonth.value--;
  }
}

const nextMonth = () => {
  if (currentMonth.value === 12) {
    currentMonth.value = 1;
    currentYear.value++;
  } else {
    currentMonth.value++;
  }
}

</script>

