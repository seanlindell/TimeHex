<template>
	<div class="w-full">
		<ChartsBaseChart :option="option" :height="height" />
	</div>
</template>

<script setup lang="ts">
import type { EChartsOption } from "echarts";
import type { ChartCategory } from "~~/shared/types/view/ChartCategory";

const props = defineProps<{
	categories: ChartCategory[];
	/** Fixed, so the canvas never scales with the category count. */
	height: number;
}>();

const { mutedColor, borderColor } = useChartTheme();

// One vertical bar per category, left to right in the order given, each in its own
// colour. Categories can number in the thousands (Entry Query fills every empty
// period between the first and last entry when grouping by day/week), so the bars
// get thinner rather than the canvas getting taller — a canvas that grows per
// category blows past the browser's max backing-store size and renders blank.
// Labels are hidden for the same reason; the totals beside the chart and the tooltip identify segments.

/** The seconds between two lines of the scale: a round length of time that draws at most five. ECharts would round the seconds themselves, and write 83.3 hours. */
const scaleStep = computed(() => {
	const longest = props.categories.reduce((max, category) => Math.max(max, category.Seconds), 0);
	const steps = [1, 5, 15, 30, 60, 120, 300, 600, 900, 1800, ...[1, 2, 3, 6, 12, 24].map((hours) => hours * 3600)];
	for (let scale = 36000; steps.at(-1)! * 5 < longest; scale *= 10) steps.push(5 * scale, 10 * scale, 20 * scale);
	// Past a minute the labels leave the seconds out, so each step is whole minutes.
	return steps.find((step) => step * 5 >= longest && (longest <= 60 || step >= 60))!;
});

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
		interval: scaleStep.value,
		max: ({ max }) => Math.max(1, Math.ceil(max / scaleStep.value)) * scaleStep.value,
		axisLabel: {
			color: mutedColor.value,
			formatter: (value: number) => formatHoursMinutes(value),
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
