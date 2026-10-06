<template>
	<div class="relative shrink-0" :style="{ width: `${size}px`, height: `${size}px` }" role="img" :aria-label="`${label ? label + ': ' : ''}${rounded}% of today's goals`">
		<svg class="h-full w-full" :viewBox="`0 0 ${size} ${size}`" aria-hidden="true">
			<circle :cx="center" :cy="center" :r="radius" fill="none" stroke="var(--ui-bg-accented)" :stroke-width="stroke" />
			<circle
				:cx="center"
				:cy="center"
				:r="radius"
				fill="none"
				:stroke="color"
				:stroke-width="stroke"
				stroke-linecap="round"
				:stroke-dasharray="dash"
				:transform="`rotate(-90 ${center} ${center})`"
				class="transition-[stroke-dasharray] duration-500 ease-out motion-reduce:transition-none"
			/>
		</svg>
		<div class="absolute inset-0 flex flex-col items-center justify-center">
			<span class="font-semibold tabular tracking-tight text-highlighted leading-none" :style="{ fontSize: `${size * 0.22}px` }">{{ rounded }}%</span>
			<span v-if="label" class="text-muted font-medium mt-1" :style="{ fontSize: `${Math.max(11, size * 0.075)}px` }">{{ label }}</span>
		</div>
	</div>
</template>

<script setup lang="ts">
/**
 * The day's goal completion as a thick rounded ring. One colour (the brand) at
 * every value: the number says how far along the day is, the ring just draws
 * it.
 */
const props = withDefaults(defineProps<{
	value: number;
	size?: number;
	stroke?: number;
	label?: string;
	color?: string;
}>(), { size: 160, stroke: 14, label: undefined, color: "var(--tiles-brand)" });

const rounded = computed(() => Math.max(0, Math.min(100, Math.floor(props.value))));
const center = computed(() => props.size / 2);
const radius = computed(() => props.size / 2 - props.stroke / 2 - 1);
const circumference = computed(() => 2 * Math.PI * radius.value);
const dash = computed(() => `${(rounded.value / 100) * circumference.value} ${circumference.value}`);
</script>
