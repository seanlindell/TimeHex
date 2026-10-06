<template>
	<div>
		<header class="flex items-center justify-between gap-4 mb-6 md:mb-8">
			<div class="min-w-0">
				<h1 class="text-4xl md:text-6xl font-semibold tracking-tight text-highlighted leading-none">
					{{ reportReady ? monthNames[(currentMonth - 1)] : "Month" }}
					<span v-if="reportReady" class="text-muted font-normal tabular">{{ currentYear }}</span>
				</h1>
				<p class="text-sm text-muted mt-2">Goal completion, day by day</p>
			</div>
			<div class="flex shrink-0 items-center gap-2">
				<UButton color="neutral" variant="outline" size="xl" icon="i-lucide-chevron-left" square aria-label="Previous month" :disabled="!reportReady" @click="previousMonth" />
				<UButton color="neutral" variant="outline" size="xl" icon="i-lucide-chevron-right" square aria-label="Next month" :disabled="!reportReady" @click="nextMonth" />
			</div>
		</header>

		<ClientOnly>
			<template v-if="reportReady">
				<section class="mb-6" aria-labelledby="summaries-heading">
					<h2 id="summaries-heading" class="text-lg font-semibold text-highlighted mb-3">Buckets this month</h2>
					<BucketTotalsList :year="currentYear" :month="currentMonth" />
				</section>

				<section aria-labelledby="calendar-heading">
					<h2 id="calendar-heading" class="sr-only">Goal completion calendar</h2>
					<CalendarGrid :month="currentMonth" :year="currentYear" />
				</section>

				<section class="surface mt-6 p-4 md:p-5" aria-labelledby="heatmap-title">
					<CollapsibleTitle id="heatmap-title" v-model:open="heatmapOpen" align="start">Hourly activity heatmap</CollapsibleTitle>
					<UCollapsible :open="heatmapOpen" :unmount-on-hide="false">
						<template #content>
							<HourlyHeatmap :start-date="heatmapStart" :end-date="heatmapEnd" :open="heatmapOpen" />
						</template>
					</UCollapsible>
				</section>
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

// Resolve the initialized month into the inclusive ISO date range the heatmap takes.
const heatmapRange = computed(() => monthRange(currentYear.value, currentMonth.value));
const heatmapStart = computed(() => heatmapRange.value.startDate);
const heatmapEnd = computed(() => heatmapRange.value.endDate);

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

</script>
