<template>
	<div :class="['rounded-full bg-accented overflow-hidden', thick ? 'h-1.5' : 'h-1']" aria-hidden="true">
		<div
			class="h-full rounded-full transition-[width] duration-500 ease-out motion-reduce:transition-none"
			:style="{ width: `${Math.max(0, Math.min(100, percentage))}%`, backgroundColor: completionColor(percentage) }"
		/>
	</div>
</template>

<script setup lang="ts">
// A goal-completion meter: the fill length is the percentage and its colour is
// the completion ramp (line grey to brand green). Decorative on purpose: the
// number it sits under carries the value in ordinary text.
withDefaults(defineProps<{ percentage: number; thick?: boolean }>(), { thick: false });
</script>
