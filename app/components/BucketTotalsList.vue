<template>
	<div v-if="bucketTotals != null">
		<div v-if="bucketTotals.length > 0" class="flex flex-col">
			<div class="totals-grid px-2 py-1 text-xs text-muted border-b border-default" aria-hidden="true">
				<span />
				<span>Bucket</span>
				<span class="text-right">Total</span>
				<span class="text-right">Per day</span>
				<span />
			</div>
			<ul class="divide-y divide-muted">
				<li v-for="bucket in bucketTotals" :key="bucket.TimeBucketId" class="totals-grid items-center px-2 py-1.5">
					<span class="size-2.5 rounded-sm shrink-0" :style="{ backgroundColor: bucket.Color ?? 'var(--ui-text-dimmed)' }" aria-hidden="true" />
					<span class="text-sm text-highlighted truncate">{{ bucket.Name }}</span>
					<span class="readout text-sm text-highlighted text-right">{{ hours(bucket.TotalDuration) }}<span class="text-muted text-xs"> h</span></span>
					<span class="readout text-sm text-default text-right">{{ (bucket.TotalDuration / (3600 * (daysInMonth ?? 30))).toFixed(1) }}<span class="text-muted text-xs"> h</span></span>
					<span class="h-1.5 rounded-sm bg-accented overflow-hidden" aria-hidden="true">
						<span class="block h-full rounded-sm" :style="{ width: `${(bucket.TotalDuration / maxDuration) * 100}%`, backgroundColor: bucket.Color ?? 'var(--ui-text-dimmed)' }" />
					</span>
				</li>
			</ul>
		</div>
		<p v-else class="text-sm text-muted py-3 text-center">No time tracked this month.</p>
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

function hours(seconds: number): string {
  const value = seconds / 3600;
  return value >= 10 ? Math.round(value).toString() : value.toFixed(1);
}
</script>

<style scoped>
.totals-grid {
	display: grid;
	grid-template-columns: 0.75rem minmax(0, 1fr) 3.5rem 3.5rem minmax(2.5rem, 10rem);
	column-gap: 0.75rem;
}
</style>
