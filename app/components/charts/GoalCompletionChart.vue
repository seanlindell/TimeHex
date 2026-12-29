<template>
	<ChartsBaseChart :option="option" :height="height" />
</template>

<script setup lang="ts">
import type { EChartsOption } from "echarts";
import type { GoalCompletionXAxisSpan } from "~~/shared/widgets/config";
import type { GoalCompletionPointView } from "~~/shared/types/view/GoalCompletionPointView";

const props = defineProps<{
	/** One sample per minute, starting at local midnight. */
	series: GoalCompletionPointView[];
	xAxisSpan: GoalCompletionXAxisSpan;
	/** In pixels; leave it out to fill the parent's height. See BaseChart. */
	height?: number;
}>();

const colorMode = useColorMode();
const background = computed(() => (colorMode.value === "dark" ? "dark" : "light"));

// Build the horizontal gradient stops: each segment takes the colour of its
// starting sample (red→cyan via getGradientColor). We only emit a stop where the
// colour changes — holding the previous colour up to the boundary then switching —
// so flat stretches stay one solid colour and the count stays small. Offsets are
// 0–1 fractions of the drawn line's bounding box, which is what echarts expects.
const gradientStops = computed<{ offset: number; color: string }[]>(() => {
	const points = props.series;
	const count = points.length;
	if (count < 2) return [];

	const stops: { offset: number; color: string }[] = [];
	let previous = getGradientColor(points[0]!.Completion, background.value);
	stops.push({ offset: 0, color: previous });

	for (let i = 1; i < count; i++) {
		const color = getGradientColor(points[i]!.Completion, background.value);
		if (color !== previous) {
			const offset = i / (count - 1);
			stops.push({ offset, color: previous });
			stops.push({ offset, color });
			previous = color;
		}
	}

	stops.push({ offset: 1, color: previous });
	return stops;
});

// A left-to-right gradient across the series' own bounding box. echarts accepts the
// same object for a line stroke and an area fill, so the two stay in step.
function gradient(alpha: number) {
	return {
		type: "linear" as const,
		x: 0,
		y: 0,
		x2: 1,
		y2: 0,
		colorStops: gradientStops.value.map((stop) => ({
			offset: stop.offset,
			color: alpha === 1 ? stop.color : hexWithAlpha(stop.color, alpha),
		})),
	};
}

function hexWithAlpha(hex: string, alpha: number) {
	const value = Math.round(Math.max(0, Math.min(1, alpha)) * 255);
	return `${hex}${value.toString(16).padStart(2, "0")}`;
}

// Samples are one-per-minute starting at local midnight, so a data index is its
// minute of the day. In "full-day" mode we pin the domain to 00:00–24:00 with
// fixed every-6-hours ticks (the line still only reaches "now"); in "day-so-far"
// mode we let the axis auto-fit the plotted range with ~6 ticks.
const MINUTES_IN_DAY = 24 * 60;
const isFullDay = computed(() => props.xAxisSpan === "full-day");

const xFormatter = (i: number) => {
	const minute = Math.round(i);
	// Within the plotted range, prefer the server's label (correct across DST).
	const point = props.series[minute];
	if (point) return point.Time;
	if (minute >= MINUTES_IN_DAY) return "24:00";
	return `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
};

// Tooltip shows a friendlier 12-hour clock instead of the axis's 24-hour labels.
function to12Hour(time: string): string {
	const [hours, minutes] = time.split(":").map(Number);
	const period = (hours ?? 0) < 12 ? "AM" : "PM";
	const hour12 = (hours ?? 0) % 12 || 12;
	return `${hour12}:${String(minutes ?? 0).padStart(2, "0")} ${period}`;
}

const { mutedColor, borderColor } = useChartTheme();

const option = computed<EChartsOption>(() => ({
	grid: { left: 8, right: 12, top: 12, bottom: 34, containLabel: true },
	tooltip: {
		trigger: "axis",
		axisPointer: { type: "line" },
		formatter: (params: unknown) => {
			const first = (params as { value: [number, number] }[])[0];
			if (!first) return "";
			const [minute, completion] = first.value;
			const point = props.series[Math.round(minute)];
			const title = point ? to12Hour(point.Time) : xFormatter(minute);
			return `<div style="font-weight:600">${escapeHtml(title)}</div>
				<div>Goal completion: <strong>${Math.round(completion)}%</strong></div>`;
		},
	},
	xAxis: {
		type: "value",
		name: "Time of day",
		nameLocation: "middle",
		nameGap: 24,
		nameTextStyle: { color: mutedColor.value },
		min: isFullDay.value ? 0 : undefined,
		max: isFullDay.value ? MINUTES_IN_DAY : undefined,
		// Every 6 hours across a pinned full day; otherwise ~6 ticks over the data.
		interval: isFullDay.value ? 360 : undefined,
		splitNumber: isFullDay.value ? undefined : 6,
		axisLabel: { color: mutedColor.value, formatter: xFormatter },
		splitLine: { show: false },
		axisLine: { lineStyle: { color: borderColor.value } },
	},
	yAxis: {
		type: "value",
		name: "Goal completion",
		nameLocation: "middle",
		nameGap: 38,
		nameTextStyle: { color: mutedColor.value },
		min: 0,
		max: 100,
		axisLabel: {
			color: mutedColor.value,
			formatter: (value: number) => `${Math.round(value)}%`,
		},
		splitLine: { lineStyle: { color: borderColor.value } },
	},
	series: [
		{
			type: "line",
			showSymbol: false,
			// One sample per minute — straight segments, matching the old linear curve.
			smooth: false,
			lineStyle: { width: 2, color: gradient(1) },
			areaStyle: { color: gradient(0.25) },
			data: props.series.map((point, index) => [index, point.Completion]),
		},
	],
}));
</script>
