<template>
	<div class="surface divide-y divide-default overflow-hidden">
		<CatalogRow
			v-for="bucket in buckets"
			:key="bucket.Id"
			:to="`/bucket/${bucket.Id}`"
			:code="bucket.Code"
			:name="bucket.Name"
			:color="bucket.Color"
			:label="`Edit bucket ${bucket.Name}`"
		>
			<template #details>{{ monthLabel(bucket.Id) }}</template>
		</CatalogRow>
		<p v-if="buckets != null && buckets.length === 0" class="px-4 py-6 text-sm text-muted">No buckets yet. Create one and start a timer in it.</p>
	</div>
</template>

<script setup lang="ts">
import type { Bucket } from "~~/shared/types/service/Bucket";
import type { BucketTotalView } from "~~/shared/types/view/BucketTotalView";
import { monthRange } from "~~/shared/reports/monthRange";

const { watchFetchError } = useApi();
const { data: buckets, error: bucketsError } = useFetch<Bucket[]>("/api/bucket/all");
watchFetchError(bucketsError, "Couldn't load buckets");

// Each row's second line: what the bucket has held so far this month, in the
// account's month. Background detail, so a failure here stays quiet.
const { now } = useAccountTimezone();
const thisMonth = computed(() => {
	const today = now();
	return monthRange(today.year, today.month);
});
const { data: totals } = useFetch<BucketTotalView[]>("/api/bucket/totals", {
	query: computed(() => ({ startDate: thisMonth.value.startDate, endDate: thisMonth.value.endDate })),
});

function monthLabel(bucketId: number): string {
	if (totals.value == null) return "";
	const total = totals.value.find((item) => item.TimeBucketId === bucketId)?.TotalDuration ?? 0;
	return total > 0 ? `${formatHoursMinutes(total)} this month` : "Nothing tracked this month";
}
</script>
