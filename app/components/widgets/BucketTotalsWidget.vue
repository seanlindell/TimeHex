<template>
	<div class="text-center">
		<BucketTotalsList :year="year" :month="month" />
	</div>
</template>

<script setup lang="ts">
import { DateTime } from "luxon";
import BucketTotalsList from "~/components/BucketTotalsList.vue";
import type { DashboardWidgetConfig } from "~~/shared/widgets/config";

const props = defineProps<{ config: DashboardWidgetConfig | null }>();

// `monthsAgo` from config (0 = current month) shifts which month is shown.
const target = computed(() => {
	const monthsAgo = props.config?.type === "bucket-totals" ? props.config.monthsAgo : 0;
	return DateTime.now().minus({ months: monthsAgo });
});
const year = computed(() => target.value.year);
const month = computed(() => target.value.month);
</script>
