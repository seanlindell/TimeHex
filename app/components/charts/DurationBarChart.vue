<template>
	<div class="flex flex-col items-center gap-3">
		<div class="w-full">
			<ChartsBaseChart :option="option" :height="height" />
		</div>
		<ChartsChartLegend v-if="!hideLegend" :categories="categories" />
	</div>
</template>

<script setup lang="ts">
import type { EChartsOption } from "echarts";
import type { ChartCategory } from "~~/shared/types/view/ChartCategory";

const props = withDefaults(
	defineProps<{
		categories: ChartCategory[];
		/** Fixed, so the canvas never scales with the category count. */
		height: number;
		hideLegend?: boolean;
	}>(),
	{ hideLegend: false },
);

const { mutedColor, borderColor } = useChartTheme();

// One vertical bar per category, left to right in the order given, each in its own
// colour. Categories can number in the thousands (Entry Query fills every empty
// period between the first and last entry when grouping by day/week), so the bars
// get thinner rather than the canvas getting taller — a canvas that grows per
// category blows past the browser's max backing-store size and renders blank.
// Labels are hidden for the same reason; the legend and tooltip identify segments.
const option = computed<EChartsOption>(() => ({
	grid: { left: 8, right: 8, top: 12, bottom: 8, containLabel: true },
	tooltip: {
		trigger: "item",
		formatter: (params: unknown) => {
			const p = params as { name: string; color: string; value: number };
			return `<div style="display:flex;align-items:center;gap:0.5rem;font-weight:700">
				<span style="width:0.75rem;height:0.75rem;border-radius:9999px;background:${escapeHtml(sanitizeCssColor(p.color))}"></span>
				<span>${escapeHtml(p.name)}</span>
			</div>
			<div>Total: ${formatDuration(p.value)}</div>`;
		},
	},
	xAxis: {
		type: "category",
		data: props.categories.map((category) => category.Label),
		axisLabel: { show: false },
		axisTick: { show: false },
		axisLine: { lineStyle: { color: borderColor.value } },
	},
	yAxis: {
		type: "value",
		name: "Hours",
		nameLocation: "middle",
		nameGap: 34,
		nameTextStyle: { color: mutedColor.value },
		axisLabel: {
			color: mutedColor.value,
			formatter: (value: number) => (value / 3600).toFixed(1),
		},
		splitLine: { lineStyle: { color: borderColor.value } },
	},
	series: [
		{
			type: "bar",
			data: props.categories.map((category) => ({
				name: category.Label,
				value: category.Seconds,
				itemStyle: { color: category.Color, borderRadius: [4, 4, 0, 0] },
			})),
		},
	],
}));
</script>
