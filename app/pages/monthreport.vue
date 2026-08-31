<template>
  <div>
    <div class="text-4xl text-center font-bold py-2">
      Month Report
    </div>

    <ClientOnly>
      <div class="flex items-center justify-around">
        <button 
          class="p-2 hover:bg-elevated rounded-full transition-colors cursor-pointer"
          @click="previousMonth"
        >
          <svg class="w-12 h-12" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="4" d="M15 19l-7-7 7-7" />
          </svg>
        </button>
        
        <div class="text-5xl font-semibold flex items-center flex-col text-center">
          {{ monthNames[(currentMonth - 1)] }} {{ currentYear }} 
          
        </div>
        
        <button 
          class="p-2 hover:bg-elevated rounded-full transition-colors cursor-pointer"
          @click="nextMonth"
        >
          <svg class="w-12 h-12" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="4" d="M9 5l7 7-7 7" />
          </svg>
        </button>
      </div>

      <div
        class="flex items-center justify-center gap-2 mt-4 cursor-pointer select-none"
        @click="summariesOpen = !summariesOpen"
      >
        <h2 class="text-2xl font-bold text-center">Bucket Summaries</h2>
        <UIcon
          name="i-heroicons:chevron-down"
          size="35"
          :class="[
            'transition-transform duration-300',
            summariesOpen ? 'rotate-180' : 'rotate-0'
          ]"
        />
      </div>
      <UCollapsible :open="summariesOpen" :unmount-on-hide="false">
        <template #content>
          <div class="text-center md:text-lg md:font-medium py-2">
            <BucketTotalsList :year="currentYear" :month="currentMonth" />
          </div>
        </template>
      </UCollapsible>

      <div
        class="flex items-center justify-center gap-2 mt-4 cursor-pointer select-none"
        @click="calendarOpen = !calendarOpen"
      >
        <h2 class="text-2xl font-bold text-center">Goal Completion Calendar</h2>
        <UIcon
          name="i-heroicons:chevron-down"
          size="35"
          :class="[
            'transition-transform duration-300',
            calendarOpen ? 'rotate-180' : 'rotate-0'
          ]"
        />
      </div>
      <UCollapsible :open="calendarOpen" :unmount-on-hide="false">
        <template #content>
          <CalendarGrid :month="currentMonth" :year="currentYear" />
        </template>
      </UCollapsible>

      <div
        class="flex items-center justify-center gap-2 mt-4 cursor-pointer select-none"
        @click="heatmapOpen = !heatmapOpen"
      >
        <h2 class="text-2xl font-bold text-center">Hourly Activity Heatmap</h2>
        <UIcon
          name="i-heroicons:chevron-down"
          size="35"
          :class="[
            'transition-transform duration-300',
            heatmapOpen ? 'rotate-180' : 'rotate-0'
          ]"
        />
      </div>
      <UCollapsible :open="heatmapOpen" :unmount-on-hide="false">
        <template #content>
          <HourlyHeatmap :start-date="heatmapStart" :end-date="heatmapEnd" :open="heatmapOpen" />
        </template>
      </UCollapsible>
    </ClientOnly>
  </div>
</template>

<script lang="ts" setup>
import { monthRange } from '~~/shared/reports/monthRange';

// "This month" is the account's month, not the device's — see useAccountTimezone.
const { now, whenLoaded } = useAccountTimezone();

const currentMonth = ref(0);
const currentYear = ref(0);

// Resolve the selected month into the inclusive ISO date range the heatmap takes.
// Empty strings while the month/year are still 0 (pre-mount); the heatmap no-ops.
const heatmapRange = computed(() =>
  currentMonth.value >= 1 && currentYear.value >= 1
    ? monthRange(currentYear.value, currentMonth.value)
    : { startDate: '', endDate: '' },
);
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

  currentMonth.value = sessionStorage.getItem("monthlyReportCurrentMonth") != null ? Number(sessionStorage.getItem("monthlyReportCurrentMonth")) : today.get('month');
  currentYear.value = sessionStorage.getItem("monthlyReportCurrentYear") != null ? Number(sessionStorage.getItem("monthlyReportCurrentYear")) : today.get('year');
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

<style>

</style>