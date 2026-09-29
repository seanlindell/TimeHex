<template>
	<div :class="['rounded-full bg-accented overflow-hidden', thick ? 'h-1.5' : 'h-1']" aria-hidden="true">
		<div
			class="h-full rounded-full transition-[width] duration-500 ease-out motion-reduce:transition-none"
			:style="{ width: `${Math.max(0, Math.min(100, percentage))}%`, backgroundColor: getGradientColor(percentage) }"
		/>
	</div>
</template>

<script setup lang="ts">
// A goal-completion meter: the fill length is the percentage and its colour is
// the app's red-to-cyan completion gradient. Decorative on purpose: the number
// it sits under carries the value in ordinary text, so the saturated gradient
// never has to pass as text.
withDefaults(defineProps<{ percentage: number; thick?: boolean }>(), { thick: false });
</script>
