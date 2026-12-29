<template>
	<div>
		<p class="text-sm font-semibold mb-3">{{ monthLabel }}</p>
		<BucketTotalsList :year="year" :month="month" />
	</div>
</template>

<script setup lang="ts">
import { DateTime } from "luxon";
import BucketTotalsList from "~/components/BucketTotalsList.vue";
import type { DashboardWidgetConfig } from "~~/shared/widgets/config";
import { monthFromNow } from "~~/shared/reports/monthRange";

const props = defineProps<{ config: DashboardWidgetConfig | null }>();

// "Current month" is the account's month, not the device's — see useAccountTimezone.
const { now } = useAccountTimezone();

// `monthsAgo` from config (0 = current month) shifts which month is shown.
const target = computed(() => {
	const monthsAgo = props.config?.type === "bucket-totals" ? props.config.monthsAgo : 0;
	return monthFromNow(now(), monthsAgo);
});
const year = computed(() => target.value.year);
const month = computed(() => target.value.month);
const monthLabel = computed(() => DateTime.utc(target.value.year, target.value.month).setLocale("en-US").toFormat("LLLL yyyy"));
</script>
