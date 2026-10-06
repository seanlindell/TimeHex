<template>
	<ClientOnly>
		<VChart
			:option="themedOption"
			:style="{ height: `${height}px`, width: '100%' }"
			:autoresize="true"
		/>
		<template #fallback>
			<div :style="{ height: `${height}px` }" />
		</template>
	</ClientOnly>
</template>

<script setup lang="ts">
import { use } from "echarts/core";
import { CanvasRenderer } from "echarts/renderers";
import { BarChart, LineChart, PieChart } from "echarts/charts";
import {
	GridComponent,
	LegendComponent,
	TooltipComponent,
} from "echarts/components";
import VChart from "vue-echarts";
import type { EChartsOption } from "echarts";

// Registered once for the whole app: every chart TimeHex draws is a bar, line/area
// or pie, so this is the full set. Tree-shaking keeps the rest of echarts out of
// the bundle — never import from "echarts" wholesale.
use([
	CanvasRenderer,
	BarChart,
	LineChart,
	PieChart,
	GridComponent,
	LegendComponent,
	TooltipComponent,
]);

const props = defineProps<{
	option: EChartsOption;
	height: number;
}>();

const { textColor, borderColor, bgColor } = useChartTheme();

const CHART_FONT = "'Recursive Variable', ui-sans-serif, system-ui, sans-serif";

// echarts paints to a canvas, so it can't consume our CSS custom properties: the
// theme tokens are resolved to concrete values and merged into the caller's option.
// The tooltip is a DOM node, but it's still styled through echarts' own options
// rather than a stylesheet — echarts creates the element up front and only attaches
// inline styles once it first shows, so a CSS class would paint an empty box on
// load.
const themedOption = computed<EChartsOption>(() => {
	const base = props.option;

	return {
		...base,
		// The canvas cannot inherit the page's font, so name it: the readout voice
		// of the one typeface, since everything a chart prints is a number or a code.
		textStyle: { color: textColor.value, fontFamily: CHART_FONT, ...(base.textStyle ?? {}) },
		tooltip: base.tooltip
			? {
					// `confine` is the whole reason for this migration: echarts keeps the
					// tooltip inside the chart's own box instead of letting it spill out
					// of the widget (see issue #57).
					confine: true,
					backgroundColor: bgColor.value,
					borderColor: borderColor.value,
					borderWidth: 1,
					padding: [8, 12],
					textStyle: { color: textColor.value, fontSize: 13, fontFamily: CHART_FONT },
					// Layering is by luminance: a line, no shadow.
					extraCssText: "border-radius:4px;box-shadow:none;",
					...base.tooltip,
				}
			: undefined,
		legend: base.legend
			? { textStyle: { color: textColor.value }, ...base.legend }
			: undefined,
	} as EChartsOption;
});
</script>
