<template>
  <div v-if="bucketTotals != null">
    <div v-if="bucketTotals.length" class="divide-y divide-muted">
      <div class="grid grid-cols-[auto_3.5rem_minmax(0,1fr)_5rem_5rem] items-center gap-3 pb-2 text-xs font-medium text-muted">
        <span class="size-3" aria-hidden="true" />
        <span>Code</span>
        <span>Bucket</span>
        <span class="text-right">Total</span>
        <span class="text-right">Per day</span>
      </div>
      <div v-for="bucket in bucketTotals" :key="bucket.TimeBucketId" class="grid grid-cols-[auto_3.5rem_minmax(0,1fr)_5rem_5rem] items-center gap-3 py-2.5 text-sm">
        <span class="size-3 rounded-[3px]" :style="{ backgroundColor: bucket.Color ?? 'var(--ui-text-dimmed)' }" aria-hidden="true" />
        <span class="display truncate text-base font-semibold" :style="{ color: bucket.Color ?? undefined }">{{ bucket.Code }}</span>
        <span class="min-w-0">
          <span class="block truncate font-medium text-highlighted">{{ bucket.Name }}</span>
          <span class="mt-1 block h-1 rounded-full bg-accented" aria-hidden="true">
            <span class="block h-full rounded-full" :style="{ width: `${(bucket.TotalDuration / maxDuration) * 100}%`, backgroundColor: bucket.Color ?? 'var(--ui-text-dimmed)' }" />
          </span>
        </span>
        <span class="text-right tabular-nums text-highlighted">{{ formatHoursMinutes(bucket.TotalDuration) }}</span>
        <span class="text-right tabular-nums text-muted">{{ formatHoursMinutes(bucket.TotalDuration / (daysInMonth ?? 30)) }}</span>
      </div>
    </div>
    <p v-else class="text-sm text-muted">Nothing tracked this month.</p>
  </div>
</template>

<script lang="ts" setup>
import type { BucketTotalView } from "~~/shared/types/view/BucketTotalView";
import { elapsedDaysInMonth, monthRange } from "~~/shared/reports/monthRange";


const props = defineProps<{
  year: number,
  month: number
}>();

// The server defines a "day" in the account's zone, so the current-month/day
// divisor is read through it; the ISO range is date-only and zone-independent.
const { now } = useAccountTimezone();

const range = computed(() => monthRange(props.year, props.month));
const startDate = computed(() => range.value.startDate);
const endDate = computed(() => range.value.endDate);

const daysInMonth = computed(() => elapsedDaysInMonth(props.year, props.month, now()));

const { run } = useApi();

const bucketTotals = asyncComputed(async () => {
  const response = await run(
    () => $fetch<BucketTotalView[]>("/api/bucket/totals?startDate=" + startDate.value + "&endDate=" + endDate.value),
    { errorTitle: "Couldn't load bucket totals" },
  );
  return (response ?? []).toSorted((a, b) => b.TotalDuration - a.TotalDuration);
});

const maxDuration = computed(() => Math.max(1, ...(bucketTotals.value ?? []).map((bucket) => bucket.TotalDuration)));
</script>
