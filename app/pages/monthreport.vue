<template>
  <div class="flex flex-col gap-4">
    <ClientOnly>
      <template v-if="reportReady">
        <div class="flex items-center gap-2">
          <UButton icon="i-lucide-chevron-left" color="neutral" variant="outline" size="sm" square aria-label="Previous month" @click="previousMonth" />
          <h1 class="text-xl font-semibold leading-tight">{{ monthNames[(currentMonth - 1)] }} <span class="readout">{{ currentYear }}</span></h1>
          <UButton icon="i-lucide-chevron-right" color="neutral" variant="outline" size="sm" square aria-label="Next month" @click="nextMonth" />
        </div>

        <section class="panel p-3 flex flex-col gap-3">
          <CollapsibleTitle v-model:open="calendarOpen" size="md">Goal completion</CollapsibleTitle>
          <UCollapsible :open="calendarOpen" :unmount-on-hide="false">
            <template #content>
              <CalendarGrid :month="currentMonth" :year="currentYear" />
            </template>
          </UCollapsible>
        </section>

        <div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <section class="panel p-3 flex flex-col gap-3">
            <CollapsibleTitle v-model:open="summariesOpen" size="md">Bucket totals</CollapsibleTitle>
            <UCollapsible :open="summariesOpen" :unmount-on-hide="false">
              <template #content>
                <BucketTotalsList :year="currentYear" :month="currentMonth" />
              </template>
            </UCollapsible>
          </section>

          <section class="panel p-3 flex flex-col gap-3">
            <CollapsibleTitle v-model:open="heatmapOpen" size="md">Hourly activity</CollapsibleTitle>
            <UCollapsible :open="heatmapOpen" :unmount-on-hide="false">
              <template #content>
                <HourlyHeatmap :start-date="heatmapStart" :end-date="heatmapEnd" :open="heatmapOpen" />
              </template>
            </UCollapsible>
          </section>
        </div>
      </template>
      <template v-else>
        <h1 class="text-xl font-semibold">Month</h1>
        <div class="panel p-6 text-sm text-muted text-center">Loading…</div>
      </template>

      <template #fallback>
        <h1 class="text-xl font-semibold">Month</h1>
        <div class="panel p-6 text-sm text-muted text-center">Loading…</div>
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

// Open by default, matching the dashboard's collapsible.
const summariesOpen = ref(true);
const calendarOpen = ref(true);

// Open by default: it sits beside the bucket totals as one of the page's three
// instruments, and a collapsed card there reads as a hole in the panel. It
// still fetches only while open.
const heatmapOpen = ref(true);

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
