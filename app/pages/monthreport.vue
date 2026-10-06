<template>
	<div>
		<ClientOnly>
			<div class="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
				<div class="min-w-0">
					<p class="text-sm text-muted">{{ monthContext }}</p>
					<h1 class="display text-2xl md:text-3xl font-semibold text-highlighted">
						<template v-if="reportReady">{{ monthNames[(currentMonth - 1)] }} {{ currentYear }}</template>
						<template v-else>&nbsp;</template>
					</h1>
				</div>

				<div v-if="reportReady" class="flex flex-wrap items-center gap-2">
					<div class="flex items-center gap-1">
						<UButton color="neutral" variant="outline" icon="i-lucide-chevron-left" square class="cursor-pointer" aria-label="Previous month" @click="previousMonth" />
						<UButton color="neutral" variant="outline" icon="i-lucide-chevron-right" square class="cursor-pointer" aria-label="Next month" @click="nextMonth" />
					</div>
					<UButton v-if="!isCurrentMonth" color="neutral" variant="outline" class="cursor-pointer" @click="goToThisMonth">This month</UButton>
				</div>
			</div>

			<template v-if="reportReady">
				<section class="mt-6 surface p-4 md:p-5">
					<CollapsibleTitle v-model:open="calendarOpen">Goal completion</CollapsibleTitle>
					<UCollapsible :open="calendarOpen" :unmount-on-hide="false">
						<template #content>
							<CalendarGrid class="mt-4" :month="currentMonth" :year="currentYear" />
						</template>
					</UCollapsible>
				</section>

				<section class="mt-5 surface p-4 md:p-5">
					<CollapsibleTitle v-model:open="summariesOpen">Buckets this month</CollapsibleTitle>
					<UCollapsible :open="summariesOpen" :unmount-on-hide="false">
						<template #content>
							<BucketTotalsList class="mt-4" :year="currentYear" :month="currentMonth" />
						</template>
					</UCollapsible>
				</section>

				<section class="mt-5 surface p-4 md:p-5">
					<CollapsibleTitle v-model:open="heatmapOpen">Hourly activity</CollapsibleTitle>
					<UCollapsible :open="heatmapOpen" :unmount-on-hide="false">
						<template #content>
							<HourlyHeatmap :start-date="heatmapStart" :end-date="heatmapEnd" :open="heatmapOpen" />
						</template>
					</UCollapsible>
				</section>
			</template>

			<template #fallback>
				<div class="min-w-0">
					<p class="text-sm text-muted">&nbsp;</p>
					<h1 class="display text-2xl md:text-3xl font-semibold text-highlighted">Month</h1>
				</div>
			</template>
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

const isCurrentMonth = computed(() => {
	const today = now();
	return currentMonth.value === today.get("month") && currentYear.value === today.get("year");
});

/** The line above the heading: where this month sits relative to the current one. */
const monthContext = computed(() => {
	if (!reportReady.value) return "\u00a0";
	const today = now();
	const distance = (currentYear.value - today.get("year")) * 12 + (currentMonth.value - today.get("month"));
	if (distance === 0) return "This month";
	if (distance === -1) return "Last month";
	if (distance === 1) return "Next month";
	return distance < 0 ? `${-distance} months ago` : `In ${distance} months`;
});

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

const goToThisMonth = () => {
  const today = now();
  currentMonth.value = today.get("month");
  currentYear.value = today.get("year");
}

</script>
