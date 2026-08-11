<template>
	<ChartsBaseChart :option="option" :height="height" />
</template>

<script setup lang="ts">
import type { EChartsOption } from "echarts";
import type { ChartCategory } from "~~/shared/types/view/ChartCategory";

const props = defineProps<{
	categories: ChartCategory[];
	height: number;
}>();

const { mutedColor, borderColor } = useChartTheme();

// One horizontal bar per category, each in its own colour. The old chart faked this
// with a stacked series and a zero-filled row per category; echarts colours bars
// per-item, so the data is just the aggregates.
const option = computed<EChartsOption>(() => ({
	grid: { left: 8, right: 16, top: 8, bottom: 28, containLabel: true },
	tooltip: {
		trigger: "item",
		formatter: (params: unknown) => {
			const p = params as { name: string; color: string; value: number };
			return `<div style="display:flex;align-items:center;gap:0.5rem;font-weight:700">
				<span style="width:0.75rem;height:0.75rem;border-radius:9999px;background:${p.color}"></span>
				<span>${escapeHtml(p.name)}</span>
			</div>
			<div>Total: ${formatDuration(p.value)}</div>`;
		},
	},
	xAxis: {
		type: "value",
		name: "Hours",
		nameLocation: "middle",
		nameGap: 26,
		nameTextStyle: { color: mutedColor.value },
		axisLabel: {
			color: mutedColor.value,
			formatter: (value: number) => (value / 3600).toFixed(1),
		},
		splitLine: { lineStyle: { color: borderColor.value } },
	},
	yAxis: {
		type: "category",
		// echarts draws the category axis bottom-up; reverse so the largest
		// aggregate (first in the sorted input) stays at the top.
		data: props.categories.map((category) => category.Label).reverse(),
		axisLabel: { color: mutedColor.value },
		axisLine: { lineStyle: { color: borderColor.value } },
	},
	series: [
		{
			type: "bar",
			data: props.categories
				.map((category) => ({
					name: category.Label,
					value: category.Seconds,
					itemStyle: { color: category.Color, borderRadius: [0, 4, 4, 0] },
				}))
				.reverse(),
		},
	],
}));
</script>
