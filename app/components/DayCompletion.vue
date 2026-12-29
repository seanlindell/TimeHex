<template>
	<div class="flex flex-col" :class="summary ? 'items-start gap-2' : compact ? 'items-center gap-1' : 'items-start gap-1.5'">
		<span v-if="effective === 'colored_text'" :class="[numberClass, 'ink']" :style="{ '--ink': colour }">{{ label }}</span>

		<span v-else-if="effective === 'dot'" :class="[numberClass, 'flex items-center', compact ? 'gap-0.5' : 'gap-1.5']">
			<span class="rounded-full shrink-0" :style="{ width: dotSize, height: dotSize, backgroundColor: colour }" aria-hidden="true" />{{ label }}
		</span>

		<span v-else-if="effective === 'underline'" :class="numberClass" :style="{ textDecoration: 'underline', textDecorationColor: colour, textDecorationThickness: '3px', textUnderlineOffset: '4px' }">{{ label }}</span>

		<template v-else>
			<span :class="numberClass">{{ label }}</span>
			<CompletionBar v-if="effective === 'bar'" :percentage="percentage" :thick="summary" :class="summary ? 'w-64' : 'self-stretch'" />
			<div v-else-if="effective === 'blocks'" class="flex" :class="compact ? 'gap-px' : 'gap-1'" aria-hidden="true">
				<span v-for="i in 5" :key="i" class="h-1.5 rounded-sm" :style="{ width: summary ? '2.5rem' : compact ? '0.4rem' : '1.125rem', backgroundColor: i <= Math.round(percentage / 20) ? colour : 'var(--ui-bg-accented)' }" />
			</div>
			<div v-else-if="effective === 'ticks'" :class="summary ? 'w-64' : 'self-stretch'" class="grid gap-0.5" style="grid-template-columns: repeat(10, minmax(0, 1fr))" aria-hidden="true">
				<span v-for="i in 10" :key="i" class="h-2 rounded-sm" :style="{ backgroundColor: i <= Math.round(percentage / 10) ? colour : 'var(--ui-bg-accented)' }" />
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
	/** A phone's calendar cell: a whole number, and everything smaller. */
	compact?: boolean;
}>(), { summary: false, compact: false });

const CELL_CHROME: DayCompletionStyle[] = ["top_stripe", "left_rail", "tint", "tint_border", "corner_dot"];

const effective = computed<DayCompletionStyle | "plain">(() => {
	if (props.summary && CELL_CHROME.includes(props.variant)) return "dot";
	if (!props.summary && CELL_CHROME.includes(props.variant)) return "plain";
	return props.variant;
});

// Rounded down in a compact cell, so a day reads 100% only when it is.
const label = computed(() => (props.compact ? `${Math.floor(props.percentage)}%` : `${props.percentage.toFixed(2)}%`));
const dotSize = computed(() => (props.summary ? "14px" : props.compact ? "5px" : "10px"));
const colour = computed(() => getGradientColor(props.percentage));
const numberClass = computed(() => (props.summary ? "display text-3xl tabular-nums text-highlighted" : props.compact ? "text-[11px] font-bold leading-none tabular-nums text-highlighted" : "text-lg font-bold leading-tight tabular-nums text-highlighted"));
</script>
