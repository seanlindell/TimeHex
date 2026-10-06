<template>
	<!-- Its own scroll region, like a calendar's day view: the page stays put and the hours move. -->
	<div ref="scroller" class="overflow-y-auto overscroll-contain focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary" tabindex="0" role="group" aria-label="Timeline, scrollable">
	<div class="relative my-4" :style="{ height: `${totalHeight}px` }">
		<!-- Hour ruler: one line per hour across the track, labelled in the gutter. -->
		<div
			v-for="mark in hourMarks"
			:key="mark.index"
			class="absolute inset-x-0 border-t border-muted"
			:style="{ top: `${mark.top}%` }"
			aria-hidden="true"
		>
			<span v-if="mark.index > 0 && !mark.underNow" class="absolute left-0 -top-2.5 w-14 whitespace-nowrap bg-default pr-2 text-right text-xs leading-5 tabular-nums text-muted">{{ mark.label }}</span>
		</div>

		<div class="absolute inset-y-0 left-16 right-3">
			<template v-for="block in placed" :key="block.key">
				<NuxtLink
					v-if="!block.isFlow"
					:to="`/entry/${block.id}`"
					:class="blockClass"
					:style="blockStyle(block)"
					:aria-label="blockLabel(block)"
					:title="blockLabel(block)"
				>
					<span v-if="block.heightPx >= 18" class="flex items-baseline gap-1.5 whitespace-nowrap" aria-hidden="true">
						<span class="font-semibold" :style="{ color: block.color }">{{ block.code }}</span>
						<span class="min-w-0 flex-1 truncate">{{ block.title }}</span>
						<span class="tabular-nums text-muted">{{ formatHoursMinutes(block.end - block.start) }}</span>
					</span>
					<span v-if="block.heightPx >= 40" class="flex items-center gap-2 whitespace-nowrap text-muted" aria-hidden="true">
						<span class="tabular-nums">{{ timeLabel(block.start) }} – {{ timeLabel(block.end) }}</span>
						<span v-for="tag in block.tags" :key="tag.Id" class="inline-flex items-center gap-0.5 font-semibold" :style="{ color: tag.Color }">
							<UIcon name="i-lucide-tag" class="size-3" aria-hidden="true" />{{ tag.Code }}
						</span>
					</span>
				</NuxtLink>

				<div
					v-else
					:class="[blockClass, 'border border-dashed']"
					:style="{ ...blockStyle(block), borderColor: block.color }"
				>
					<span v-if="block.heightPx >= 18" class="flex items-baseline gap-1.5 whitespace-nowrap">
						<span class="relative flex size-2 shrink-0 self-center" aria-hidden="true">
							<span class="absolute inline-flex size-full animate-ping rounded-full bg-now opacity-60 motion-reduce:animate-none" />
							<span class="relative inline-flex size-2 rounded-full bg-now" />
						</span>
						<span class="font-semibold" :style="{ color: block.color }">{{ block.code }}</span>
						<span class="min-w-0 flex-1 truncate">{{ block.title }}</span>
						<span class="tabular-nums text-muted">running · {{ formatHoursMinutes(block.end - block.start) }}</span>
					</span>
					<span v-else class="sr-only">Running timer: {{ block.code }} {{ block.title }}</span>
					<span v-if="block.heightPx >= 40" class="flex items-center gap-2 whitespace-nowrap text-muted">
						<span class="tabular-nums">since {{ timeLabel(block.start) }}</span>
						<span v-for="tag in block.tags" :key="tag.Id" class="inline-flex items-center gap-0.5 font-semibold" :style="{ color: tag.Color }">
							<UIcon name="i-lucide-tag" class="size-3" aria-hidden="true" />{{ tag.Code }}
						</span>
					</span>
				</div>
			</template>

			<!-- The "now" line, on today only. -->
			<div v-if="nowTop != null" ref="nowEl" class="pointer-events-none absolute inset-x-0 z-10" :style="{ top: `${nowTop}%` }" aria-hidden="true">
				<div class="h-0.5 bg-now" />
				<span class="absolute -left-16 -top-2.5 w-14 whitespace-nowrap bg-default pr-2 text-right text-xs font-semibold leading-5 tabular-nums text-now-ink">{{ nowLabel }}</span>
				<span class="absolute -left-1 -top-[3px] size-2 rounded-full bg-now" />
			</div>
		</div>

		<p v-if="placed.length === 0" class="absolute left-16 text-sm text-muted" :style="{ top: `${emptyHintTop}px` }">Nothing tracked on this day.</p>
	</div>
	</div>
</template>

<script setup lang="ts">
import { DateTime } from "luxon";
import type { EntryView } from "~~/shared/types/view/EntryView";
import type { EntryTagView } from "~~/shared/types/view/EntryTagView";
import type { CurrentFlowView } from "~~/shared/types/view/CurrentFlowView";
import type { Tag } from "~~/shared/types/service/Tag";

// The day as a vertical 24-hour track. Each entry is a block positioned and
// sized by its start and end; entries that overlap share the width side by
// side; the running timer is drawn live from its start to now; and on today a
// line marks the current moment.
const props = defineProps<{
	entries: EntryView[];
	/** The day's bounds as unix seconds, in the account's zone. */
	dayStart: number;
	dayEnd: number;
	/** Unix seconds, ticking, when the day is today; null otherwise. */
	nowSeconds: number | null;
	/** The running timer, when the day is today and one is running. */
	flow: CurrentFlowView | null;
	/** Every tag, to name the running timer's. */
	tags: Tag[];
}>();

/** One pixel a minute: tall enough for a fifteen-minute entry to carry a line of text. */
const HOUR_HEIGHT = 60;

const { fromSeconds } = useAccountTimezone();

const dayLength = computed(() => Math.max(1, props.dayEnd - props.dayStart));
const hours = computed(() => Math.max(1, Math.round(dayLength.value / 3600)));
const totalHeight = computed(() => hours.value * HOUR_HEIGHT);

const hourMarks = computed(() => Array.from({ length: hours.value }, (_, index) => ({
	index,
	top: (index / hours.value) * 100,
	label: hourLabel(index),
	// The now label takes the gutter when it lands within a line's height of the hour.
	underNow: nowTop.value != null && Math.abs((nowTop.value / 100) * totalHeight.value - index * HOUR_HEIGHT) < 16,
})));

function hourLabel(hour: number): string {
	if (hour === 0 || hour === 24) return "12 AM";
	if (hour === 12) return "12 PM";
	return hour < 12 ? `${hour} AM` : `${hour - 12} PM`;
}

interface Block {
	key: string;
	id: number | null;
	isFlow: boolean;
	start: number;
	end: number;
	code: string;
	title: string;
	color: string;
	tags: EntryTagView[];
}

interface PlacedBlock extends Block {
	lane: number;
	lanes: number;
	topPct: number;
	heightPct: number;
	heightPx: number;
}

const blocks = computed<Block[]>(() => {
	const result: Block[] = [];

	for (const entry of props.entries) {
		const start = Math.max(entry.StartTime, props.dayStart);
		const end = Math.min(entry.EndTime, props.dayEnd);
		if (end <= start) continue;

		result.push({
			key: `entry-${entry.Id}`,
			id: entry.Id,
			isFlow: false,
			start,
			end,
			code: entry.TimeBucketCode ?? "",
			title: entry.Description || entry.TimeBucketName || "",
			color: entry.TimeBucketColor ?? "var(--ui-text-dimmed)",
			tags: entry.Tags,
		});
	}

	const flow = props.flow;
	if (flow != null && flow.Id != null && flow.StartTime != null && props.nowSeconds != null) {
		const start = Math.max(flow.StartTime, props.dayStart);
		const end = Math.min(Math.max(props.nowSeconds, start + 60), props.dayEnd);
		if (end > start) {
			result.push({
				key: "flow",
				id: null,
				isFlow: true,
				start,
				end,
				code: flow.Code ?? flow.TimeBucketCode ?? "",
				title: flow.Description || flow.TimeBucketName || "",
				color: flow.TimeBucketColor ?? "var(--ui-text-dimmed)",
				tags: flow.Tags
					.map((id) => props.tags.find((tag) => tag.Id === id))
					.filter((tag): tag is Tag => tag != null)
					.map((tag) => ({ Id: tag.Id, Code: tag.Code, Name: tag.Name, Color: tag.Color })),
			});
		}
	}

	return result.sort((a, b) => a.start - b.start || (b.end - b.start) - (a.end - a.start));
});

// Lane packing: blocks that overlap form a cluster; within it each block takes
// the first lane that is free by the time it starts, and every block in the
// cluster shares the width by the cluster's lane count.
const placed = computed<PlacedBlock[]>(() => {
	const result: PlacedBlock[] = [];
	let cluster: { items: (Block & { lane: number })[]; laneEnds: number[]; maxEnd: number } | null = null;

	const closeCluster = () => {
		if (cluster == null) return;
		const lanes = cluster.laneEnds.length;
		for (const item of cluster.items) {
			const heightPct = ((item.end - item.start) / dayLength.value) * 100;
			result.push({
				...item,
				lanes,
				topPct: ((item.start - props.dayStart) / dayLength.value) * 100,
				heightPct,
				heightPx: (heightPct / 100) * totalHeight.value,
			});
		}
		cluster = null;
	};

	for (const block of blocks.value) {
		if (cluster != null && block.start >= cluster.maxEnd) closeCluster();

		if (cluster == null) cluster = { items: [], laneEnds: [], maxEnd: 0 };

		let lane = cluster.laneEnds.findIndex((end) => end <= block.start);
		if (lane === -1) {
			lane = cluster.laneEnds.length;
			cluster.laneEnds.push(block.end);
		} else {
			cluster.laneEnds[lane] = block.end;
		}

		cluster.items.push({ ...block, lane });
		cluster.maxEnd = Math.max(cluster.maxEnd, block.end);
	}
	closeCluster();

	return result;
});

const blockClass = "absolute overflow-hidden rounded-md border-l-[3px] px-2 py-0.5 text-xs leading-4 text-highlighted transition-[filter] motion-reduce:transition-none hover:brightness-[0.96] dark:hover:brightness-[1.15] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary";

function blockStyle(block: PlacedBlock): Record<string, string> {
	const gap = block.lanes > 1 ? 3 : 0;
	return {
		top: `${block.topPct}%`,
		height: `max(${block.heightPct}%, 3px)`,
		left: `calc(${(block.lane / block.lanes) * 100}% + ${block.lane > 0 ? gap : 0}px)`,
		width: `calc(${100 / block.lanes}% - ${gap}px)`,
		borderLeftColor: block.color,
		backgroundColor: `color-mix(in oklab, ${block.color} var(--block-tint), var(--ui-bg))`,
	};
}

function timeLabel(seconds: number): string {
	return fromSeconds(seconds).setLocale("en-US").toLocaleString(DateTime.TIME_SIMPLE);
}

function blockLabel(block: PlacedBlock): string {
	const tags = block.tags.length ? `, tagged ${block.tags.map((tag) => tag.Code).join(", ")}` : "";
	return `${block.code} ${block.title}, ${timeLabel(block.start)} to ${timeLabel(block.end)}, ${formatHoursMinutes(block.end - block.start)}${tags}`;
}

const nowTop = computed(() => {
	if (props.nowSeconds == null) return null;
	if (props.nowSeconds < props.dayStart || props.nowSeconds > props.dayEnd) return null;
	return ((props.nowSeconds - props.dayStart) / dayLength.value) * 100;
});

const nowLabel = computed(() => (props.nowSeconds == null ? "" : timeLabel(props.nowSeconds)));

const scroller = ref<HTMLElement | null>(null);
const nowEl = ref<HTMLElement | null>(null);

/** Where an empty day says so: at the hour the region opens on. */
const OPENING_HOUR = 7;
const emptyHintTop = computed(() => OPENING_HOUR * HOUR_HEIGHT + 16);

/** Scrolls the region so `fraction` of the day sits `offset` of the way down it. */
function scrollToFraction(fraction: number, offset: number, smooth: boolean) {
	const element = scroller.value;
	if (element == null) return;

	const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
	element.scrollTo({
		top: Math.max(0, fraction * totalHeight.value - element.clientHeight * offset),
		behavior: smooth && !reducedMotion ? "smooth" : "auto",
	});
}

/**
 * Brings the current moment into view: a little past the middle where the
 * region is tall, and near the top on a phone, where the dock and the tab bar
 * cover the lower part of the page until it is scrolled.
 */
function scrollToNow(smooth = true) {
	if (nowTop.value == null) return;
	const roomy = window.matchMedia("(min-width: 1024px)").matches;
	scrollToFraction(nowTop.value / 100, roomy ? 0.55 : 0.3, smooth);
}

// Open where the day is: at now on today, otherwise at the first thing
// tracked, otherwise at the start of a waking day — never on six empty hours
// of night.
onMounted(() => {
	nextTick(() => {
		if (nowTop.value != null) {
			scrollToNow(false);
			return;
		}

		const first = placed.value[0];
		const fraction = first != null ? first.topPct / 100 : OPENING_HOUR / hours.value;
		scrollToFraction(fraction, 0.08, false);
	});
});

defineExpose({ scrollToNow });
</script>
