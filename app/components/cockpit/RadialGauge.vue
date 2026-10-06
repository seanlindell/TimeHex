<template>
	<div class="relative inline-flex items-center justify-center" :style="{ width: `${size}px`, height: `${size}px` }">
		<svg :viewBox="`0 0 ${size} ${size}`" class="block" :width="size" :height="size" aria-hidden="true">
			<!-- Track: a 270° sweep, open at the bottom like a dial. -->
			<path :d="arcPath(0, 1)" fill="none" stroke="var(--ui-bg-accented)" :stroke-width="stroke" stroke-linecap="butt" />
			<!-- Fill: the same sweep, cut at the value. -->
			<path
				v-if="fraction > 0"
				:d="arcPath(0, fraction)"
				fill="none"
				:stroke="fillColor"
				:stroke-width="stroke"
				stroke-linecap="butt"
				class="transition-[d] duration-500 ease-out motion-reduce:transition-none"
			/>
			<!-- Scale ticks at 0, 25, 50, 75 and 100. -->
			<line
				v-for="tick in ticks"
				:key="tick"
				:x1="tickPoint(tick, radius + stroke / 2 + 2).x"
				:y1="tickPoint(tick, radius + stroke / 2 + 2).y"
				:x2="tickPoint(tick, radius + stroke / 2 + 5).x"
				:y2="tickPoint(tick, radius + stroke / 2 + 5).y"
				stroke="var(--ui-border-accented)"
				stroke-width="1"
			/>
		</svg>
		<div class="absolute inset-0 flex flex-col items-center justify-center">
			<span class="readout font-semibold leading-none text-highlighted" :style="{ fontSize: `${size * 0.22}px` }">{{ Math.round(value) }}<span class="text-muted" :style="{ fontSize: `${size * 0.12}px` }">%</span></span>
			<span v-if="label" class="ui-text text-muted leading-none mt-1" :style="{ fontSize: `${Math.max(10, size * 0.09)}px` }">{{ label }}</span>
		</div>
	</div>
</template>

<script setup lang="ts">
/**
 * A radial gauge: a 270° dial whose fill is the value and whose colour follows
 * instrument conventions — amber while short of target, ok-green at 100%.
 * The number sits in the dial in the readout voice, so the colour is never the
 * only carrier of the value.
 */
const props = withDefaults(defineProps<{
	/** 0–100. */
	value: number;
	size?: number;
	stroke?: number;
	label?: string;
}>(), { size: 120, stroke: 8, label: undefined });

const START_ANGLE = 225; // degrees clockwise from 12 o'clock: the lower left, so the gap sits at the bottom
const SWEEP = 270;
const ticks = [0, 0.25, 0.5, 0.75, 1];

const fraction = computed(() => Math.max(0, Math.min(1, props.value / 100)));
const radius = computed(() => props.size / 2 - props.stroke / 2 - 7);
const center = computed(() => props.size / 2);

const fillColor = computed(() => (props.value >= 100 ? "var(--cp-ok)" : "var(--cp-amber)"));

/**
 * Rounded to a hundredth of a pixel: Node and the browser disagree in the last
 * digit of a sine, and an unrounded path would hydrate as a mismatch.
 */
const round = (value: number) => Math.round(value * 100) / 100;

function pointAt(fractionOfSweep: number, r: number) {
	const angle = ((START_ANGLE + SWEEP * fractionOfSweep) * Math.PI) / 180;
	// 0° is up, angles grow clockwise.
	return {
		x: round(center.value + r * Math.sin(angle)),
		y: round(center.value - r * Math.cos(angle)),
	};
}

function tickPoint(fractionOfSweep: number, r: number) {
	return pointAt(fractionOfSweep, r);
}

function arcPath(from: number, to: number) {
	const start = pointAt(from, radius.value);
	const end = pointAt(to, radius.value);
	const sweepDegrees = SWEEP * (to - from);
	const largeArc = sweepDegrees > 180 ? 1 : 0;
	return `M ${start.x} ${start.y} A ${radius.value} ${radius.value} 0 ${largeArc} 1 ${end.x} ${end.y}`;
}
</script>
