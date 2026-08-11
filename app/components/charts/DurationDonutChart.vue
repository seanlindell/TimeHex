<template>
	<div class="flex flex-col items-center gap-3">
		<div class="relative" :style="{ width: `${size}px`, height: `${size}px` }">
			<ChartsBaseChart :option="option" :height="size" />
			<!-- Centre label sits over the hole. The echarts legend is disabled below,
			     so the donut is centred in its box and this lines up with it. -->
			<div
				class="absolute inset-0 flex items-center justify-center pointer-events-none"
			>
				<slot />
			</div>
		</div>

		<div
			v-if="!hideLegend"
			class="flex flex-wrap justify-center gap-x-4 gap-y-1 max-w-full"
		>
			<span
				v-for="category in categories"
				:key="category.Label"
				class="flex items-center gap-1.5 text-sm"
			>
				<span
					class="size-2.5 rounded-full shrink-0"
					:style="{ backgroundColor: category.Color }"
				/>
				{{ category.Label }}
			</span>
		</div>
	</div>
</template>

<script setup lang="ts">
import type { EChartsOption } from "echarts";
import type { ChartCategory } from "~~/shared/types/view/ChartCategory";

const props = withDefaults(
	defineProps<{
		categories: ChartCategory[];
		size: number;
		/** Ring thickness in px, matching the old chart's 40px arc. */
		arcWidth?: number;
		hideLegend?: boolean;
	}>(),
	{ arcWidth: 40, hideLegend: false },
);

// echarts grows the hovered slice outward by this many px. The ring has to stop
// that far short of the canvas edge, otherwise the slice you're hovering is clipped
// by the canvas on the way out. The extra couple of px keep the grown slice from
// landing exactly on the edge, where antialiasing shaves it.
const HOVER_GROWTH = 10;
const EDGE_PADDING = 2;

const option = computed<EChartsOption>(() => {
	const outer = props.size / 2 - HOVER_GROWTH - EDGE_PADDING;
	// On the small mobile donut the reserve above would eat most of the hole, so cap
	// the ring at a share of the radius. Desktop is wide enough that `arcWidth` wins
	// and nothing changes.
	const ring = Math.min(props.arcWidth, outer * 0.55);
	const inner = Math.max(0, outer - ring);

	return {
		tooltip: {
			trigger: "item",
			formatter: (params: unknown) => {
				const p = params as { name: string; color: string; value: number };
				return `<span style="display:flex;align-items:center;gap:0.5rem">
					<span style="width:0.75rem;height:0.75rem;border-radius:9999px;background:${p.color}"></span>
					<span>${escapeHtml(p.name)}: ${formatDuration(p.value)}</span>
				</span>`;
			},
		},
		series: [
			{
				type: "pie",
				radius: [`${inner}px`, `${outer}px`],
				center: ["50%", "50%"],
				avoidLabelOverlap: false,
				label: { show: false },
				labelLine: { show: false },
				// A hair of padding between slices, standing in for the old padAngle.
				padAngle: 1,
				itemStyle: { borderRadius: 2 },
				// Pinned rather than left to the default so the headroom reserved
				// above always matches what the hover actually adds.
				emphasis: { scale: true, scaleSize: HOVER_GROWTH },
				data: props.categories.map((category) => ({
					name: category.Label,
					value: category.Seconds,
					itemStyle: { color: category.Color },
				})),
			},
		],
	};
});
</script>
