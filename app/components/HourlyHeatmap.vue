<template>
  <div class="p-4 sm:p-6">
    <!-- View toggle -->
    <div class="pb-4">
      <p class="text-center text-sm text-muted">
        Most Frequently Tracked Bucket Per Hour
      </p>
      <div class="flex justify-center pt-3">
        <USwitch v-model="splitByDay" label="Split by day" />
      </div>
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
      No time tracked in this range.
    </div>

    <!-- Heatmap -->
    <template v-else>
      <div
        ref="gridEl"
        class="grid gap-0.5"
        :class="splitByDay ? 'w-full' : 'mx-auto max-w-55'"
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
          <template v-for="col in columnCount" :key="`cell-${hour - 1}-${col - 1}`">
            <!-- 24px tall: the WCAG 2.2 minimum target size for a focusable control. -->
            <button
              v-if="cellBucketId(hour - 1, col - 1) != null"
              type="button"
              class="h-6 rounded-sm cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              :style="cellStyle(cellBucketId(hour - 1, col - 1))"
              :aria-label="`${cellTimeLabel(hour - 1, col - 1)}: ${nameById.get(cellBucketId(hour - 1, col - 1)!) ?? 'Unknown'}`"
              @click="onCellClick($event, hour - 1, col - 1)"
            />
            <div v-else class="h-6 rounded-sm bg-elevated" />
          </template>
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

    <!-- Tooltip shown when a cell is clicked -->
    <div
      v-if="tooltip"
      ref="tooltipEl"
      :style="{ left: `${tooltip.x}px`, top: `${tooltip.y}px` }"
      class="pointer-events-none fixed z-50 -translate-x-1/2 -translate-y-full rounded-md border border-default bg-default px-3 py-2 shadow-lg"
      :class="tooltipReady ? 'visible' : 'invisible'"
    >
      <div class="flex items-center gap-2">
        <span
          class="h-3 w-3 shrink-0 rounded-full"
          :style="{ backgroundColor: tooltip.color }"
        />
        <span class="whitespace-nowrap font-medium text-default">{{ tooltip.name }}</span>
      </div>
      <div class="whitespace-nowrap pt-0.5 text-sm text-muted">
        {{ tooltip.time }}
      </div>
    </div>
  </div>
</template>

<script lang="ts" setup>
import { formatHour } from '~~/shared/utils/clockFormat';
import type { HourlyHeatmapView } from '~~/shared/types/view/HourlyHeatmapView';

const props = defineProps<{
  // Inclusive ISO calendar dates (YYYY-MM-DD) bounding the range to show.
  startDate: string;
  endDate: string;
  open: boolean;
}>();

const dayLabels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const dayFullLabels = [
  'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday',
];

const { run } = useApi();

const splitByDay = ref(true);
const loading = ref(false);
const data = ref<HourlyHeatmapView | null>(null);
let loadedKey = '';
// Bumped by every load and every refresh, so only the newest request's answer
// is kept: two requests for the same range can still finish out of order.
let generation = 0;

const gridEl = ref<HTMLElement | null>(null);
const tooltipEl = ref<HTMLElement | null>(null);
const tooltip = ref<{ x: number; y: number; name: string; color: string; time: string } | null>(null);
// Hidden until measured, so the pre-clamp position never flashes on screen.
const tooltipReady = ref(false);

// Dismiss the tooltip on any click that is not on a heatmap cell.
onClickOutside(tooltipEl, () => { tooltip.value = null; }, { ignore: [gridEl] });

const rangeKey = computed(() => `${props.startDate}/${props.endDate}`);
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

// Only fetch once the collapsible is open, and refetch when the range changes
// while it is open — so nothing loads until the user expands the section.
async function loadHeatmap() {
  const start = props.startDate;
  const end = props.endDate;
  if (!start || !end) return;

  const key = rangeKey.value;
  const mine = ++generation;
  tooltip.value = null;
  // Loading until the newest request settles, not the first one to finish.
  loading.value = true;
  const result = await run(
    () => $fetch<HourlyHeatmapView>(
      `/api/entry/heatmap?startDate=${start}&endDate=${end}`,
    ),
    { errorTitle: "Couldn't load heatmap" },
  );
  if (mine !== generation) return;
  loading.value = false;
  // The range can change while a request is in flight — most notably when the
  // account timezone resolves after the first paint and shifts the month. A
  // slower earlier request must not overwrite a newer one's data, so drop any
  // result whose range is no longer the current one (the watcher has already
  // launched a fetch for that range).
  if (result && key === rangeKey.value) {
    data.value = result;
    loadedKey = key;
  }
}

watch(
  () => [props.open, rangeKey.value] as const,
  ([open]) => {
    if (open && loadedKey !== rangeKey.value) loadHeatmap();
  },
  { immediate: true },
);

// A write over the page (the header timer, Quick entry) changes the hours.
const refreshed = useDataRefreshSignal();
watch(refreshed, () => {
  // Also while collapsed: a request still in flight from before the write
  // must not mark the old hours as loaded.
  generation++;
  loadedKey = '';
  if (props.open) loadHeatmap();
});

// Switching views moves the cells, so a lingering tooltip would be misplaced.
watch(splitByDay, () => { tooltip.value = null; });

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

// The grid is drawn only once the browser has loaded its hours, so its clock
// can follow the reader's locale.
const { localClock } = useClockFormat();
const clock = computed(() => localClock());

function hourLabel(hour: number): string {
  if (hour % 3 !== 0) return '';
  return formatHour(hour, clock.value);
}

function cellTimeLabel(hour: number, colIndex: number): string {
  const range = `${formatHour(hour, clock.value)} – ${formatHour((hour + 1) % 24, clock.value)}`;
  return splitByDay.value ? `${dayFullLabels[colIndex]} · ${range}` : range;
}

function onCellClick(event: MouseEvent, hour: number, colIndex: number) {
  const bucketId = cellBucketId(hour, colIndex);
  if (bucketId == null) {
    tooltip.value = null;
    return;
  }

  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
  tooltipReady.value = false;
  tooltip.value = {
    x: rect.left + rect.width / 2,
    y: rect.top - 8,
    name: nameById.value.get(bucketId) ?? 'Unknown',
    color: colorById.value.get(bucketId) ?? '#888888',
    time: cellTimeLabel(hour, colIndex),
  };

  // The tooltip is centred over the cell, but on narrow/mobile widths the edge
  // columns would push it past the viewport. Once it has rendered, measure its
  // width and clamp the centre so the whole tooltip stays on-screen, then reveal.
  nextTick(() => {
    const el = tooltipEl.value;
    if (el == null || tooltip.value == null) return;
    const margin = 8;
    const half = el.offsetWidth / 2;
    const max = window.innerWidth - margin - half;
    tooltip.value.x = Math.max(margin + half, Math.min(tooltip.value.x, max));
    tooltipReady.value = true;
  });
}
</script>
