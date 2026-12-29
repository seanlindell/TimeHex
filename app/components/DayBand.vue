<template>
	<!--
		The whole day as one strip: every entry where it happened, in its bucket's
		colour. A picture of the list below, which holds the same entries as
		links: a block can be two pixels wide, too small to be a control. A
		screen reader gets one sentence. Pointing at a block (or tapping it)
		says what it is and lets the others step back.
	-->
	<div>
		<p class="sr-only">{{ summary }}</p>
		<div aria-hidden="true" class="relative">
			<div ref="strip" class="relative rounded-2xl bg-elevated overflow-hidden" :class="[tall ? 'h-24 sm:h-28 md:h-48' : 'h-20 md:h-28', { 'ring-1 ring-inset ring-default': entries.length === 0 }]">
				<div v-for="hour in ticks" :key="`line-${hour.at}`" class="absolute inset-y-0 w-px bg-accented" :style="{ left: hour.left }" />
				<div
					v-for="block in blocks"
					:key="block.id"
					:data-band-entry="block.code"
					class="@container absolute flex flex-col justify-end overflow-hidden transition-[background-color,color,opacity] duration-200 motion-reduce:transition-none"
					:class="{ 'opacity-75': active != null && active.id !== block.id }"
					:style="{ left: block.left, width: block.width, top: block.top, height: block.height, backgroundColor: block.color, color: block.ink }"
					@pointerenter="show(block.id)"
					@pointerleave="leave"
				>
					<!-- The room around the label is inside it: padding on the block would widen a short entry over its neighbours. -->
					<span v-if="block.whole" class="hidden @min-[3.6rem]:block p-1.5 md:p-2">
						<span class="code block text-xs @min-[5.5rem]:text-lg @min-[8rem]:text-2xl truncate">{{ block.code }}</span>
						<span class="block mt-0.5 text-xs font-semibold truncate">{{ block.length }}</span>
					</span>
					<span v-else class="hidden @min-[3.6rem]:block px-1.5 py-0.5 md:px-2 code text-xs truncate">{{ block.code }}</span>
				</div>
				<div v-if="nowLeft" class="absolute inset-y-0 w-0.5 bg-(--ui-text-highlighted)" :style="{ left: nowLeft }" />
			</div>
			<!--
				Shifted left by the same share of its own width as its place along the
				strip, so it always touches its block and never leaves the strip. The
				padding on top joins the two, so the pointer can move onto it.
			-->
			<Transition enter-from-class="opacity-0" leave-to-class="opacity-0">
				<div
					v-if="active"
					data-band-tip
					class="absolute z-5 pt-2 w-max max-w-[min(20rem,100%)] transition-[left,translate,opacity] duration-150 ease-out motion-reduce:transition-none"
					:class="tall ? 'top-24 sm:top-28 md:top-48' : 'top-20 md:top-28'"
					:style="{ left: active.middle, translate: `-${active.middle}` }"
					@pointerenter="show(active.id)"
					@pointerleave="leave"
				>
					<div class="rounded-lg border border-default bg-default px-3 py-2 shadow-lg text-sm">
						<p class="flex items-center gap-2 font-semibold text-highlighted">
							<span class="swatch size-2.5 shrink-0 rounded-full" :style="{ backgroundColor: active.color }" />
							<span class="truncate">{{ active.name }}</span>
							<span class="ml-auto pl-3 tabular-nums">{{ active.length }}</span>
						</p>
						<p v-if="active.note" class="truncate">{{ active.note }}</p>
						<p class="text-muted tabular-nums whitespace-nowrap">{{ active.time }}</p>
					</div>
				</div>
			</Transition>
			<div class="relative h-5 mt-1.5 text-xs text-muted tabular-nums">
				<span v-for="hour in ticks" :key="hour.at" class="absolute -translate-x-1/2 whitespace-nowrap" :class="{ 'hidden sm:block': !hour.major }" :style="{ left: hour.left }">{{ hour.label }}</span>
			</div>
		</div>
	</div>
</template>

<script setup lang="ts">
import { onClickOutside, useEventListener } from "@vueuse/core";
import { inkOn } from "~/utils/inkOn";
import { overlapLanes } from "~/utils/overlapLanes";
import { formatHour, type HourCycle } from "~~/shared/utils/clockFormat";

/** `name` is the bucket's, `note` what was written on the entry. */
interface BandEntry { id: number; start: number; end: number; code: string; name: string; note?: string; color: string }

const props = defineProps<{
	entries: BandEntry[];
	/** The day's first and last instant, in epoch seconds. The strip widens to hold an entry the day owns past either one. */
	dayStart: number;
	dayEnd: number;
	/** The current instant, when it falls in this day. */
	now?: number | null;
	/** Clock time of an instant. `end` marks the end of an entry, which is read on the clock the entry ended by when the zone changes at that instant. */
	clock: (seconds: number, end?: boolean) => string;
	/** Hour on that clock, its minutes as a fraction: 13.5 is half past one. */
	hourOf: (seconds: number) => number;
	/** What the hours under the strip are written on. */
	hourCycle?: HourCycle;
	/** The landing page's size. */
	tall?: boolean;
}>();

const from = computed(() => Math.min(props.dayStart, ...props.entries.map((entry) => entry.start)));
const to = computed(() => Math.max(props.dayEnd, ...props.entries.map((entry) => entry.end)));
const percent = (seconds: number) => `${(((seconds - from.value) / (to.value - from.value)) * 100).toFixed(3)}%`;

// Nothing stops two entries from covering the same time: those share the height, or one would hide the other.
const lanes = computed(() => overlapLanes(props.entries));
const blocks = computed(() => props.entries.map((entry) => ({
	id: entry.id,
	...laneBox(entry.id),
	code: entry.code,
	color: entry.color,
	ink: inkOn(entry.color),
	name: entry.name,
	note: entry.note,
	left: percent(entry.start),
	middle: percent((entry.start + entry.end) / 2),
	// A hairline between neighbours, and never too thin to see.
	width: `max(2px, calc(${(((entry.end - entry.start) / (to.value - from.value)) * 100).toFixed(3)}% - 2px))`,
	length: formatHoursMinutes(entry.end - entry.start),
	time: `${props.clock(entry.start)} to ${props.clock(entry.end, true)}`,
})));

function laneBox(id: number) {
	const { lane, lanes: count } = lanes.value.get(id) ?? { lane: 0, lanes: 1 };
	const share = 100 / count;
	return { whole: count === 1, top: `${lane * share}%`, height: count === 1 ? "100%" : `calc(${share}% - 2px)` };
}

const strip = ref<HTMLElement | null>(null);
const activeId = ref<number | null>(null);
const active = computed(() => blocks.value.find((block) => block.id === activeId.value) ?? null);

let hiding: ReturnType<typeof setTimeout> | undefined;
function show(id: number) {
	clearTimeout(hiding);
	activeId.value = id;
}
function hide() {
	clearTimeout(hiding);
	activeId.value = null;
}
/**
 * Not at once, so crossing the hairline between two entries does not make it
 * blink. A finger "leaves" as soon as it lifts: then it stays until the next
 * tap elsewhere.
 */
function leave(event: PointerEvent) {
	if (event.pointerType === "touch") return;
	clearTimeout(hiding);
	hiding = setTimeout(hide, 80);
}
onBeforeUnmount(() => clearTimeout(hiding));
onClickOutside(strip, hide);
useEventListener("keydown", (event: KeyboardEvent) => { if (event.key === "Escape") hide(); });

const hourLabel = (hour: number) => (props.hourCycle === "h23" ? formatHour(hour, "h23") : `${hour % 12 || 12}${hour < 12 ? "a" : "p"}`);

// By quarters of an hour: a day that changes zone, or Lord Howe's half-hour
// clock change, moves the full hours off the ones counted from midnight.
const QUARTER = 900;
const ticks = computed(() => {
	const list: { at: number; left: string; label: string; major: boolean }[] = [];
	for (let at = Math.ceil(props.dayStart / QUARTER) * QUARTER; at <= props.dayEnd; at += QUARTER) {
		const hour = props.hourOf(at);
		if (hour % 3 !== 0 || (at === props.dayStart && from.value === at) || (at === props.dayEnd && to.value === at)) continue;
		list.push({ at, left: percent(at), label: hourLabel(hour), major: hour % 6 === 0 });
	}
	return list;
});

const nowLeft = computed(() => (props.now != null && props.now > from.value && props.now < to.value ? percent(props.now) : null));

const summary = computed(() => props.entries.length === 0
	? "Nothing tracked on this day."
	: `Timeline of ${props.entries.length} ${props.entries.length === 1 ? "entry" : "entries"}, from ${props.clock(Math.min(...props.entries.map((entry) => entry.start)))} to ${props.clock(Math.max(...props.entries.map((entry) => entry.end)), true)}.`);
</script>
