<template>
  <div class="p-4 sm:p-6">
    <!-- View toggle -->
    <div class="flex items-center justify-between gap-4 pb-4">
      <p class="text-sm text-muted">
        Most frequently tracked bucket per hour
      </p>
      <USwitch v-model="splitByDay" label="Split by day" />
    </div>

    <!-- Loading -->
    <div v-if="loading && data == null">
      <USkeleton class="h-72 w-full" />
    </div>

    <!-- Empty -->
    <div
      v-else-if="!hasData"
      class="py-10 text-center text-muted"
    >
      No time tracked this month.
    </div>

    <!-- Heatmap -->
    <template v-else>
      <div
        class="grid gap-0.5"
        :class="splitByDay ? 'w-full' : 'mx-auto max-w-[220px]'"
        :style="{ gridTemplateColumns: `auto repeat(${columnCount}, minmax(0, 1fr))` }"
      >
        <!-- Header row -->
        <div />
        <div
          v-for="(label, i) in columnLabels"
          :key="`head-${i}`"
          class="pb-1 text-center text-[10px] font-medium text-muted sm:text-xs"
        >
          {{ label }}
        </div>

        <!-- Hour rows -->
        <template v-for="hour in 24" :key="`row-${hour - 1}`">
          <div
            class="flex items-center justify-end pr-1.5 text-[10px] leading-none text-muted sm:text-xs"
          >
            {{ hourLabel(hour - 1) }}
          </div>
          <div
            v-for="col in columnCount"
            :key="`cell-${hour - 1}-${col - 1}`"
            class="h-3 rounded-sm sm:h-4"
            :class="cellBucketId(hour - 1, col - 1) == null ? 'bg-elevated' : ''"
            :style="cellStyle(cellBucketId(hour - 1, col - 1))"
            :title="cellTitle(hour - 1, col - 1)"
          />
        </template>
      </div>

      <!-- Legend -->
      <div class="flex flex-wrap justify-center gap-x-4 gap-y-1.5 pt-5 text-xs sm:text-sm">
        <div
          v-for="bucket in data!.Buckets"
          :key="`legend-${bucket.Id}`"
          class="flex items-center gap-1.5"
        >
          <span
            class="h-2.5 w-2.5 shrink-0 rounded-full"
            :style="{ backgroundColor: bucket.Color }"
          />
          <span class="whitespace-nowrap text-muted">{{ bucket.Name }}</span>
        </div>
      </div>
    </template>
  </div>
</template>

<script lang="ts" setup>
import { DateTime } from 'luxon';
import type { HourlyHeatmapView } from '~~/shared/types/view/HourlyHeatmapView';

const props = defineProps<{
  year: number;
  month: number;
  open: boolean;
}>();

const dayLabels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const splitByDay = ref(true);
const loading = ref(false);
const data = ref<HourlyHeatmapView | null>(null);
let loadedKey = '';

const monthKey = computed(() => `${props.year}-${props.month}`);
const hasData = computed(() => (data.value?.Buckets.length ?? 0) > 0);

const columnCount = computed(() => (splitByDay.value ? 7 : 1));
const columnLabels = computed(() => (splitByDay.value ? dayLabels : ['All days']));

const colorById = computed(() => {
  const map = new Map<number, string>();
  for (const bucket of data.value?.Buckets ?? []) map.set(bucket.Id, bucket.Color);
  return map;
});

const nameById = computed(() => {
  const map = new Map<number, string>();
  for (const bucket of data.value?.Buckets ?? []) map.set(bucket.Id, bucket.Name);
  return map;
});

// Only fetch once the collapsible is open, and refetch when the month changes
// while it is open — so nothing loads until the user expands the section.
async function loadHeatmap() {
  if (props.year < 1 || props.month < 1) return;

  const key = monthKey.value;
  const monthStart = DateTime.fromObject({ year: props.year, month: props.month, day: 1 });
  const start = monthStart.toISODate();
  const end = monthStart.endOf('month').toISODate();
  if (start == null || end == null) return;

  loading.value = true;
  try {
    data.value = await $fetch<HourlyHeatmapView>(
      `/api/entry/heatmap?startDate=${start}&endDate=${end}`,
    );
    loadedKey = key;
  } finally {
    loading.value = false;
  }
}

watch(
  () => [props.open, monthKey.value] as const,
  ([open]) => {
    if (open && loadedKey !== monthKey.value) loadHeatmap();
  },
  { immediate: true },
);

function cellBucketId(hour: number, colIndex: number): number | null {
  if (data.value == null) return null;
  return splitByDay.value
    ? (data.value.Weekly[colIndex]?.[hour] ?? null)
    : (data.value.Combined[hour] ?? null);
}

function cellStyle(bucketId: number | null) {
  if (bucketId == null) return undefined;
  return { backgroundColor: colorById.value.get(bucketId) ?? '#888888' };
}

function hourLabel(hour: number): string {
  if (hour % 3 !== 0) return '';
  const period = hour < 12 ? 'am' : 'pm';
  const display = hour % 12 === 0 ? 12 : hour % 12;
  return `${display}${period}`;
}

function formatHour(hour: number): string {
  const period = hour < 12 ? 'am' : 'pm';
  const display = hour % 12 === 0 ? 12 : hour % 12;
  return `${display}${period}`;
}

function cellTitle(hour: number, colIndex: number): string {
  const bucketId = cellBucketId(hour, colIndex);
  if (bucketId == null) return '';
  const name = nameById.value.get(bucketId) ?? 'Unknown';
  const range = `${formatHour(hour)}–${formatHour((hour + 1) % 24)}`;
  return splitByDay.value ? `${dayLabels[colIndex]} ${range} · ${name}` : `${range} · ${name}`;
}
</script>
