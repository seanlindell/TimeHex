<template>
	<!-- The day's score as the brand's hexagon, its outline filling clockwise from the top. The number is ordinary text, so the gradient never has to pass as text. -->
	<div class="relative inline-grid place-items-center" :style="{ width: `min(100%, ${size}px)`, aspectRatio: '1 / 1.06', containerType: 'inline-size' }">
		<svg viewBox="0 0 100 106" class="absolute inset-0 w-full h-full" fill="none" aria-hidden="true">
			<path :d="HEXAGON" stroke="var(--ui-bg-accented)" :stroke-width="stroke" stroke-linejoin="round" />
			<path
				v-if="shown > 0"
				:d="HEXAGON"
				:stroke="getGradientColor(value)"
				:stroke-width="stroke"
				stroke-linejoin="round"
				stroke-linecap="round"
				pathLength="100"
				:stroke-dasharray="`${shown} 100`"
				class="transition-[stroke-dasharray] duration-700 ease-out motion-reduce:transition-none"
			/>
		</svg>
		<div class="relative text-center"><slot><span class="display text-highlighted tabular-nums" :style="{ fontSize: value >= 100 ? '19cqi' : '22cqi' }">{{ Math.floor(value) }}%</span></slot></div>
	</div>
</template>

<script setup lang="ts">
const props = withDefaults(defineProps<{ value: number; size?: number; stroke?: number }>(), { size: 180, stroke: 8 });

// Starts at the top vertex, where a clock's twelve is.
const HEXAGON = "M50 6 91 29.5v47L50 100 9 76.5v-47Z";
const shown = computed(() => Math.max(0, Math.min(100, props.value)));
</script>
