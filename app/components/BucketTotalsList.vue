<template>
	<div v-if="bucketTotals != null">
		<table v-if="bucketTotals.length" class="w-full text-left tabular-nums">
			<thead class="text-xs text-muted">
				<tr>
					<th scope="col" class="font-medium pb-2">Bucket</th>
					<th scope="col" class="font-medium pb-2 pl-3 text-right whitespace-nowrap">Hours Total</th>
					<th scope="col" class="font-medium pb-2 pl-3 text-right whitespace-nowrap">Per Day</th>
				</tr>
			</thead>
			<tbody>
				<tr v-for="bucket in bucketTotals" :key="bucket.TimeBucketId" class="align-bottom">
					<th scope="row" class="w-full py-1.5 font-semibold">
						<span class="block wrap-anywhere leading-tight mb-1.5">{{ bucket.Name }}</span>
						<!-- Against the largest bucket, so the bars compare with each other. -->
						<span class="block h-2 rounded-full bg-accented overflow-hidden" aria-hidden="true">
							<span class="swatch block h-full rounded-full" :style="{ width: `${(bucket.TotalDuration / largest) * 100}%`, backgroundColor: bucket.Color ?? 'var(--ui-text-muted)' }" />
						</span>
					</th>
					<td class="py-1 pl-3 text-right display text-xl text-highlighted leading-none">{{ Math.round(bucket.TotalDuration / 3600) }}</td>
					<td class="py-1 pl-3 text-right text-muted leading-none">{{ (bucket.TotalDuration / (3600 * (daysInMonth ?? 30))).toFixed(1) }}</td>
				</tr>
			</tbody>
		</table>
		<p v-else class="py-6 text-center text-muted">No time tracked in this month.</p>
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
const refreshed = useDataRefreshSignal();

const bucketTotals = asyncComputed(async () => {
  // Read before the request so a write over the page reruns it.
  void refreshed.value;
  const response = await run(
    () => $fetch<BucketTotalView[]>("/api/bucket/totals?startDate=" + startDate.value + "&endDate=" + endDate.value),
    { errorTitle: "Couldn't load bucket totals" },
  );
  return (response ?? []).toSorted((a, b) => b.TotalDuration - a.TotalDuration);
});

const largest = computed(() => Math.max(1, ...(bucketTotals.value ?? []).map((bucket) => bucket.TotalDuration)));
</script>
