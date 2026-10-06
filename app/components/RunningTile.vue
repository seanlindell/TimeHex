<template>
	<section
		class="relative flex flex-col rounded-tile shadow-tile p-4 md:p-6 min-h-56 md:min-h-64"
		:style="{ backgroundColor: paint, color: ink }"
		aria-labelledby="running-tile-title"
	>
		<div class="flex items-start justify-between gap-3">
			<div class="min-w-0">
				<div class="flex items-center gap-2">
					<span class="relative flex size-2.5" aria-hidden="true">
						<span class="absolute inline-flex h-full w-full rounded-full opacity-60 animate-ping motion-reduce:animate-none" :style="{ backgroundColor: ink }" />
						<span class="relative inline-flex size-2.5 rounded-full" :style="{ backgroundColor: ink }" />
					</span>
					<span class="text-xs font-medium opacity-85">Running since {{ startedAt }}</span>
				</div>
				<h2 id="running-tile-title" class="mt-1 text-2xl md:text-3xl font-semibold tracking-tight leading-tight truncate">
					{{ flow.TimeBucketName }}
				</h2>
			</div>
			<span class="shrink-0 text-2xl md:text-3xl font-semibold tracking-tight leading-none opacity-60" aria-hidden="true">{{ flow.TimeBucketCode }}</span>
		</div>

		<div class="mt-4 md:mt-6 flex-1">
			<ClientOnly>
				<div class="text-5xl md:text-6xl xl:text-7xl font-semibold tracking-tight tabular leading-none" role="timer" aria-live="off">{{ displayTime }}</div>
				<template #fallback>
					<div class="text-5xl md:text-6xl xl:text-7xl font-semibold tracking-tight tabular leading-none">0:00:00</div>
				</template>
			</ClientOnly>
			<p v-if="flow.Description" class="mt-3 text-base md:text-lg font-medium leading-snug line-clamp-2">{{ flow.Description }}</p>
			<div v-if="flowTags.length" class="mt-3 flex flex-wrap gap-1.5">
				<TagChip v-for="tag in flowTags" :key="tag.Id" :tag="tag" size="sm" />
			</div>
		</div>

		<div class="mt-5 flex flex-wrap items-center gap-2">
			<!-- Rose with a rim in the tile's ink, so Stop stands off a pink or red bucket too. -->
			<UButton
				color="error"
				size="xl"
				icon="i-lucide-square"
				class="border-2"
				:style="{ borderColor: rim }"
				:loading="pending"
				@click="stop"
			>
				Stop
			</UButton>
			<button
				v-for="action in actions"
				:key="action.label"
				type="button"
				class="inline-flex h-11 items-center gap-2 rounded-full px-4 text-sm font-medium cursor-pointer transition-opacity motion-reduce:transition-none hover:opacity-80 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2"
				:style="{ backgroundColor: wash, outlineColor: ink }"
				:disabled="pending"
				@click="action.run"
			>
				<UIcon :name="action.icon" class="size-4" aria-hidden="true" />
				{{ action.label }}
			</button>
		</div>

		<FlowAdjustModal v-model:open="adjustOpen" :flow="flow" :buckets="buckets" :tags="tags" @saved="refreshAll" />
		<FlowSplitModal v-model:open="splitOpen" :flow="flow" :buckets="buckets" @saved="refreshAll" />
	</section>
</template>

<script setup lang="ts">
import { useTimestamp } from "@vueuse/core";
import { DateTime } from "luxon";
import type { Bucket } from "~~/shared/types/service/Bucket";
import type { Tag } from "~~/shared/types/service/Tag";
import type { CurrentFlowView } from "~~/shared/types/view/CurrentFlowView";

/**
 * The raised, living tile: the running timer painted in its bucket's colour
 * with the clock inside it. Stop is the big action. Adjust (`flow/replace`)
 * and Split (`flow/split`) are corrections, so they are the two quieter pills
 * beside it. Switching is not here at all: tapping any other tile is the
 * switch.
 */
const props = defineProps<{
	flow: CurrentFlowView;
	buckets: Bucket[];
	tags: Tag[];
	flowTags: Tag[];
}>();

const { stop: stopFlow, refreshAll } = useFlowData();
const { fromSeconds } = useAccountTimezone();

const pending = ref(false);
const adjustOpen = ref(false);
const splitOpen = ref(false);

const paint = computed(() => props.flow.TimeBucketColor ?? "#13a06e");
const ink = computed(() => textColorOn(paint.value));
const onDark = computed(() => !isLightColor(paint.value));
/** A translucent wash of the ink, for the secondary controls on the paint. */
const wash = computed(() => (onDark.value ? "rgb(255 255 255 / 0.18)" : "rgb(11 21 17 / 0.1)"));
const rim = computed(() => (onDark.value ? "rgb(255 255 255 / 0.55)" : "rgb(11 21 17 / 0.45)"));

// The readout only shows whole seconds, so tick once a second rather than on
// every animation frame (VueUse's default).
const timeStamp = useTimestamp({ interval: 1000 });

const displayTime = computed(() => {
	if (props.flow.StartTime == null) return "0:00:00";
	return formatFlowDuration(timeStamp.value, props.flow.StartTime);
});

const startedAt = computed(() => {
	if (props.flow.StartTime == null) return "";
	return fromSeconds(props.flow.StartTime).setLocale("en-US").toLocaleString(DateTime.TIME_SIMPLE);
});

const actions = [
	{ label: "Adjust", icon: "i-lucide-square-pen", run: () => { adjustOpen.value = true; } },
	{ label: "Split", icon: "i-lucide-scissors", run: () => { splitOpen.value = true; } },
];

async function stop() {
	if (pending.value) return;
	await stopFlow(pending);
}
</script>
