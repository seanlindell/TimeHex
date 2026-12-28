<template>
	<div ref="donutBox" class="flex justify-center p-3">
		<ChartsDurationDonutChart
			v-if="type === 'donut'"
			:categories="categories"
			:size="doughnutSize"
			:arc-width="40"
			:hide-legend="hideLegend"
		>
			<div v-if="doughnutSize > 300" class="text-center font-bold md:text-lg text-xs">
				{{ label }}
			</div>
		</ChartsDurationDonutChart>
		<div v-else class="w-full max-w-200">
			<ChartsDurationBarChart
				:categories="categories"
				:height="barChartHeight"
				:hide-legend="hideLegend"
			/>
		</div>
	</div>
</template>

<script setup lang="ts">
import type { ChartCategory } from "~~/shared/types/view/ChartCategory";

// The chart above Entry Query's results. A component of its own so that the
// page can leave it, and the chart engine it brings, out of its first load.
defineProps<{
	type: string;
	categories: ChartCategory[];
	/** What the slices are, in the middle of a large donut. */
	label?: string;
	hideLegend?: boolean;
}>();

// Tailwind's `md`, capped at the chart's box (see useDonutSize). The server
// never renders the charts that read it, which appear once a query has run
// (#246).
const donutBox = useTemplateRef<HTMLElement>("donutBox");
const doughnutSize = useDonutSize(donutBox);
// The bar chart takes the same breakpoint, uncapped: it fills its box across,
// so a narrow box needs no shorter chart. Read only by that chart, which the
// server never renders either.
const isMd = useMediaQuery("(min-width: 48rem)");
const barChartHeight = computed(() => (isMd.value ? 325 : 150));
</script>
