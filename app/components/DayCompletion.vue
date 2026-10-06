<template>
	<div class="flex flex-col items-center" :class="summary ? 'gap-2' : compact ? 'gap-0.5' : 'gap-1.5'">
		<span v-if="effective === 'colored_text'" :class="numberClass" :style="{ color: colour }">{{ label }}</span>

		<span v-else-if="effective === 'dot'" :class="[numberClass, 'flex items-center gap-1']">
			<span class="rounded-full shrink-0" :style="{ width: dotSize, height: dotSize, backgroundColor: colour }" aria-hidden="true" />{{ label }}
		</span>

		<span v-else-if="effective === 'underline'" :class="numberClass" :style="{ textDecoration: 'underline', textDecorationColor: colour, textDecorationThickness: '2px', textUnderlineOffset: '3px' }">{{ label }}</span>

		<template v-else>
			<span :class="numberClass">{{ label }}</span>
			<CompletionBar v-if="effective === 'bar'" :percentage="percentage" :thick="summary" :class="summary ? 'w-48' : 'self-stretch min-w-8'" />
			<div v-else-if="effective === 'blocks'" class="flex gap-px" aria-hidden="true">
				<span v-for="i in 5" :key="i" class="h-1 rounded-[1px]" :style="{ width: summary ? '1.5rem' : '0.4rem', backgroundColor: i <= Math.round(percentage / 20) ? colour : 'var(--ui-bg-accented)' }" />
			</div>
			<div v-else-if="effective === 'ticks'" :class="summary ? 'w-48' : 'self-stretch min-w-8'" class="grid gap-px" style="grid-template-columns: repeat(10, minmax(0, 1fr))" aria-hidden="true">
				<span v-for="i in 10" :key="i" class="h-1 rounded-[1px]" :style="{ backgroundColor: i <= Math.round(percentage / 10) ? colour : 'var(--ui-bg-accented)' }" />
			</div>
		</template>
	</div>
</template>

<script setup lang="ts">
import type { DayCompletionStyle } from "~~/shared/utils/dayCompletionStyle";

// A day's completion percentage, drawn the way the account asked for. The
// styles that colour the cell itself (stripe, rail, tint, corner dot) are the
// calendar cell's job; here they show a plain number, and on the summary line
// they borrow the dot.
const props = withDefaults(defineProps<{
	percentage: number;
	variant: DayCompletionStyle;
	/** The month's average line: bigger, and never a cell-chrome style. */
	summary?: boolean;
	/** The heat-grid cell: a small whole number. */
	compact?: boolean;
}>(), { summary: false, compact: false });

const CELL_CHROME: DayCompletionStyle[] = ["top_stripe", "left_rail", "tint", "tint_border", "corner_dot"];

const effective = computed<DayCompletionStyle | "plain">(() => {
	if (props.summary && CELL_CHROME.includes(props.variant)) return "dot";
	if (!props.summary && CELL_CHROME.includes(props.variant)) return "plain";
	return props.variant;
});

const label = computed(() => (props.compact ? `${Math.round(props.percentage)}%` : `${props.percentage.toFixed(2)}%`));
const colour = computed(() => getGradientColor(props.percentage));
const dotSize = computed(() => (props.summary ? "10px" : props.compact ? "6px" : "8px"));
const numberClass = computed(() => {
	if (props.summary) return "readout text-2xl font-semibold text-highlighted";
	if (props.compact) return "readout text-xs leading-none text-highlighted";
	return "readout text-base font-semibold text-highlighted";
});
</script>
