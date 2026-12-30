<template>
	<ClientOnly>
		<VChart
			:option="themedOption"
			:style="{ height: heightStyle, width: '100%' }"
			:autoresize="true"
		/>
		<template #fallback>
			<div :style="{ height: heightStyle }" />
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
	/**
	 * In pixels. Leave it out to fill the parent's height instead, and size the
	 * parent in CSS: a height that changes by breakpoint has to be a class, as
	 * the server cannot know the window width a number would be read from (#246).
	 */
	height?: number;
}>();

const heightStyle = computed(() => (props.height == null ? "100%" : `${props.height}px`));

const { textColor, borderColor, bgColor, fontFamily } = useChartTheme();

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
		textStyle: { color: textColor.value, fontFamily: fontFamily.value, ...(base.textStyle ?? {}) },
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
					textStyle: { color: textColor.value, fontSize: 14 },
					extraCssText:
						"border-radius:8px;box-shadow:0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1);",
					...base.tooltip,
				}
			: undefined,
		legend: base.legend
			? { textStyle: { color: textColor.value }, ...base.legend }
			: undefined,
	} as EChartsOption;
});
</script>
