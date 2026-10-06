<template>
	<div class="flex flex-col items-center gap-1.5" :class="summary && !compact ? 'gap-3' : ''">
		<span v-if="effective === 'colored_text'" :class="numberClass" :style="{ color: colour }">{{ label }}</span>

		<span v-else-if="effective === 'dot'" :class="[numberClass, 'flex items-center gap-1.5']">
			<span class="rounded-full shrink-0" :style="{ width: summary && !compact ? '14px' : '10px', height: summary && !compact ? '14px' : '10px', backgroundColor: colour }" aria-hidden="true" />{{ label }}
		</span>

		<span v-else-if="effective === 'underline'" :class="numberClass" :style="{ textDecoration: 'underline', textDecorationColor: colour, textDecorationThickness: '3px', textUnderlineOffset: '4px' }">{{ label }}</span>

		<template v-else>
			<span :class="numberClass">{{ label }}</span>
			<CompletionBar v-if="effective === 'bar'" :percentage="percentage" :thick="summary" :class="summary ? 'w-48' : 'self-stretch'" />
			<div v-else-if="effective === 'blocks'" class="flex gap-1" aria-hidden="true">
				<span v-for="i in 5" :key="i" class="h-1.5 rounded-full" :style="{ width: summary ? '2rem' : '1.1rem', backgroundColor: i <= Math.round(percentage / 20) ? colour : 'var(--ui-bg-accented)' }" />
			</div>
			<div v-else-if="effective === 'ticks'" :class="summary ? 'w-48' : 'self-stretch'" class="grid gap-0.5" style="grid-template-columns: repeat(10, minmax(0, 1fr))" aria-hidden="true">
				<span v-for="i in 10" :key="i" class="h-2 rounded-full" :style="{ backgroundColor: i <= Math.round(percentage / 10) ? colour : 'var(--ui-bg-accented)' }" />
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
	/** A summary that sits inside a pill, so it keeps the cell's type size. */
	compact?: boolean;
}>(), { summary: false, compact: false });

const CELL_CHROME: DayCompletionStyle[] = ["top_stripe", "left_rail", "tint", "tint_border", "corner_dot"];

const effective = computed<DayCompletionStyle | "plain">(() => {
	if (props.summary && CELL_CHROME.includes(props.variant)) return "dot";
	if (!props.summary && CELL_CHROME.includes(props.variant)) return "plain";
	return props.variant;
});

const label = computed(() => `${props.percentage.toFixed(2)}%`);
const colour = computed(() => getGradientColor(props.percentage));
const numberClass = computed(() => {
	if (props.summary && !props.compact) return "text-4xl font-semibold tabular tracking-tight";
	return "text-base font-semibold tabular text-highlighted";
});
</script>
