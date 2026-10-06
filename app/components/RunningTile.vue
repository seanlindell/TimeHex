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
					<span class="text-xs font-medium opacity-80">Running</span>
				</div>
				<h2 id="running-tile-title" class="mt-1 text-2xl md:text-3xl font-semibold tracking-tight leading-tight truncate">
					{{ flow.TimeBucketName }}
				</h2>
			</div>

			<UDropdownMenu :items="menuItems" :content="{ align: 'end' }">
				<button
					type="button"
					class="flex size-10 shrink-0 items-center justify-center rounded-full cursor-pointer transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2"
					:style="{ backgroundColor: wash, outlineColor: ink }"
					aria-label="More timer actions"
					:disabled="pending"
				>
					<UIcon name="i-lucide-ellipsis" class="size-5" aria-hidden="true" />
				</button>
			</UDropdownMenu>
		</div>

		<div class="mt-4 md:mt-6 flex-1">
			<ClientOnly>
				<div class="text-5xl md:text-7xl font-semibold tracking-tight tabular leading-none" aria-live="off">{{ displayTime }}</div>
				<template #fallback>
					<div class="text-5xl md:text-7xl font-semibold tracking-tight tabular leading-none">0:00:00</div>
				</template>
			</ClientOnly>
			<p v-if="flow.Description" class="mt-3 text-base md:text-lg font-medium leading-snug line-clamp-2">{{ flow.Description }}</p>
			<div v-if="flowTags.length" class="mt-3 flex flex-wrap gap-1.5">
				<TagChip v-for="tag in flowTags" :key="tag.Id" :tag="tag" size="sm" />
			</div>
		</div>

		<div class="mt-5 flex items-center gap-3">
			<UButton
				color="error"
				size="xl"
				icon="i-lucide-square"
				class="rounded-full"
				aria-label="Stop timer"
				:loading="pending"
				@click="stop"
			>
				Stop
			</UButton>
			<button
				type="button"
				class="inline-flex h-11 items-center gap-2 rounded-full px-4 text-sm font-medium cursor-pointer transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2"
				:style="{ backgroundColor: wash, outlineColor: ink }"
				:disabled="pending"
				@click="show"
			>
				<UIcon name="i-lucide-arrow-left-right" class="size-4" aria-hidden="true" />
				Switch
			</button>
			<span class="ml-auto text-xs opacity-80 tabular hidden sm:inline">since {{ startedAt }}</span>
		</div>

		<FlowAdjustModal v-model:open="adjustOpen" :flow="flow" :buckets="buckets" :tags="tags" @saved="refreshAll" />
		<FlowSplitModal v-model:open="splitOpen" :flow="flow" :buckets="buckets" @saved="refreshAll" />
	</section>
</template>

<script setup lang="ts">
import type { DropdownMenuItem } from "@nuxt/ui";
import { useTimestamp } from "@vueuse/core";
import { DateTime } from "luxon";
import type { Bucket } from "~~/shared/types/service/Bucket";
import type { Tag } from "~~/shared/types/service/Tag";
import type { CurrentFlowView } from "~~/shared/types/view/CurrentFlowView";

/**
 * The raised, living tile: the running timer painted in its bucket's colour
 * with the clock inside it. Stop and Switch are the two big actions; Adjust
 * (`flow/replace`) and Split (`flow/split`) sit behind the menu because they
 * are corrections rather than the next thing you do.
 */
const props = defineProps<{
	flow: CurrentFlowView;
	buckets: Bucket[];
	tags: Tag[];
	flowTags: Tag[];
}>();

const { stop: stopFlow, refreshAll } = useFlowData();
const { show } = useTimerSheet();
const { fromSeconds } = useAccountTimezone();

const pending = ref(false);
const adjustOpen = ref(false);
const splitOpen = ref(false);

const paint = computed(() => props.flow.TimeBucketColor ?? "#13a06e");
const ink = computed(() => textColorOn(paint.value));
/** A translucent wash of the ink, for the secondary controls on the paint. */
const wash = computed(() => (ink.value === "#ffffff" ? "rgb(255 255 255 / 0.18)" : "rgb(11 21 17 / 0.1)"));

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

const menuItems: DropdownMenuItem[] = [
	{ label: "Adjust timer…", icon: "i-lucide-square-pen", onSelect: () => { adjustOpen.value = true; } },
	{ label: "Split timer…", icon: "i-lucide-scissors", onSelect: () => { splitOpen.value = true; } },
];

async function stop() {
	if (pending.value) return;
	await stopFlow(pending);
}
</script>
