<template>
	<!--
		The whole day as one strip: every entry where it happened, in its bucket's
		colour. A picture of the list below, which holds the same entries as
		links: a block can be two pixels wide, too small to be a control. A
		screen reader gets one sentence.
	-->
	<div>
		<p class="sr-only">{{ summary }}</p>
		<div aria-hidden="true">
			<div class="relative rounded-2xl bg-elevated overflow-hidden" :class="[tall ? 'h-24 sm:h-28 md:h-48' : 'h-20 md:h-28', { 'ring-1 ring-inset ring-default': entries.length === 0 }]">
				<div v-for="hour in ticks" :key="`line-${hour.at}`" class="absolute inset-y-0 w-px bg-accented" :style="{ left: hour.left }" />
				<div
					v-for="block in blocks"
					:key="block.id"
					class="@container absolute inset-y-0 flex flex-col justify-end transition-colors duration-300 motion-reduce:transition-none"
					:style="{ left: block.left, width: block.width, backgroundColor: block.color, color: block.ink }"
					:title="block.title"
				>
					<!-- The room around the label is inside it: padding on the block would widen a short entry over its neighbours. -->
					<span class="hidden @min-[3.6rem]:block p-1.5 md:p-2">
						<span class="code block text-xs @min-[5.5rem]:text-lg @min-[8rem]:text-2xl truncate">{{ block.code }}</span>
						<span class="block mt-0.5 text-xs font-semibold truncate">{{ block.length }}</span>
					</span>
				</div>
				<div v-if="nowLeft" class="absolute inset-y-0 w-0.5 bg-(--ui-text-highlighted)" :style="{ left: nowLeft }" />
			</div>
			<div class="relative h-5 mt-1.5 text-xs text-muted tabular-nums">
				<span v-for="hour in ticks" :key="hour.at" class="absolute -translate-x-1/2 whitespace-nowrap" :class="{ 'hidden sm:block': !hour.major }" :style="{ left: hour.left }">{{ hour.label }}</span>
			</div>
		</div>
	</div>
</template>

<script setup lang="ts">
import { inkOn } from "~/utils/inkOn";

export interface BandEntry { id: number; start: number; end: number; code: string; name: string; color: string }

const props = defineProps<{
	entries: BandEntry[];
	/** The day's first and last instant, in epoch seconds. The strip widens to hold an entry the day owns past either one. */
	dayStart: number;
	dayEnd: number;
	/** The current instant, when it falls in this day. */
	now?: number | null;
	/** Clock time of an instant, in the account's zone. */
	clock: (seconds: number) => string;
	hourOf: (seconds: number) => number;
	/** The landing page's size. */
	tall?: boolean;
}>();

const from = computed(() => Math.min(props.dayStart, ...props.entries.map((entry) => entry.start)));
const to = computed(() => Math.max(props.dayEnd, ...props.entries.map((entry) => entry.end)));
const percent = (seconds: number) => `${(((seconds - from.value) / (to.value - from.value)) * 100).toFixed(3)}%`;

const blocks = computed(() => props.entries.map((entry) => ({
	id: entry.id,
	code: entry.code,
	color: entry.color,
	ink: inkOn(entry.color),
	left: percent(entry.start),
	// A hairline between neighbours, and never too thin to see.
	width: `max(2px, calc(${(((entry.end - entry.start) / (to.value - from.value)) * 100).toFixed(3)}% - 2px))`,
	length: formatHoursMinutes(entry.end - entry.start),
	title: `${entry.name}, ${props.clock(entry.start)} to ${props.clock(entry.end)}`,
})));

const ticks = computed(() => {
	const list: { at: number; left: string; label: string; major: boolean }[] = [];
	for (let at = props.dayStart; at <= props.dayEnd; at += 3600) {
		const hour = props.hourOf(at);
		if (hour % 3 !== 0 || (at === props.dayStart && from.value === at) || (at === props.dayEnd && to.value === at)) continue;
		list.push({ at, left: percent(at), label: hour === 0 ? "12a" : hour === 12 ? "12p" : hour < 12 ? `${hour}a` : `${hour - 12}p`, major: hour % 6 === 0 });
	}
	return list;
});

const nowLeft = computed(() => (props.now != null && props.now > from.value && props.now < to.value ? percent(props.now) : null));

const summary = computed(() => props.entries.length === 0
	? "Nothing tracked on this day."
	: `Timeline of ${props.entries.length} ${props.entries.length === 1 ? "entry" : "entries"}, from ${props.clock(Math.min(...props.entries.map((entry) => entry.start)))} to ${props.clock(Math.max(...props.entries.map((entry) => entry.end)))}.`);
</script>
