<template>
	<ClientOnly>
		<!--
			On a phone the card fills what the account button leaves of the header;
			above md it is as wide as its content needs, up to that room. The title
			gives way first: it is clamped to one line, and wrap-anywhere lets it
			shrink to nothing, so it never sets the card's minimum. The code and the
			clock never give way: when they and the buttons do not fit on one line
			(a four-letter code at 320px), the buttons move to a second line, at any
			width. A bucket or tag code saved before the 3-4 character rule keeps
			its length, so each code is capped at 5em, wider than any four
			characters, and a longer one is cut short rather than pushing the clock
			or a tag chip off the card.
		-->
		<div v-if="data != null && data.Id != null" :style="borderStyle" class="p-1.5 pl-3 rounded-2xl border-3 min-w-0 flex-1 md:flex-initial md:min-w-80">
			<div class="flex flex-wrap justify-between gap-x-2 gap-y-1 md:gap-x-3 items-center">
				<div class="flex flex-1 gap-2 md:gap-3 items-center">
					<div class="code text-xl md:text-2xl shrink-0 truncate max-w-[5em]" :style="{ color: data.TimeBucketColor ?? undefined }">{{ data.Code }}</div>

					<div class="flex flex-col">
						<div class="text-sm font-semibold leading-tight line-clamp-1 wrap-anywhere md:max-w-64">{{ title }}</div>
						<div class="display text-xl text-highlighted tabular-nums">{{ displayTime }}</div>
						<button
							v-if="flowTags.length"
							type="button"
							class="flex flex-wrap items-center gap-1 mt-0.5 min-h-6 py-1 rounded-md cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
							:aria-label="tagsLabel"
							:disabled="pending"
							@click="adjustOpen = true"
						>
							<!-- The space between chips takes no room in the flex row, but keeps the codes apart in the button's text, which its name has to contain. -->
							<template v-for="tag in shownTags" :key="tag.Id">
								<span
									class="flex items-center gap-0.5 text-[10px] md:text-xs font-semibold leading-none px-1.5 py-0.5 rounded-full"
									:style="{ color: tag.Color, backgroundColor: tag.Color + '22' }"
								><Icon name="i-lucide-tag" class="shrink-0" aria-hidden="true" /><span class="truncate max-w-[5em]">{{ tag.Code }}</span></span>{{ " " }}
							</template>
							<span
								v-if="hiddenTagCount > 0"
								class="text-[10px] md:text-xs font-semibold leading-none px-1.5 py-0.5 rounded-full text-default bg-elevated"
							>+{{ hiddenTagCount }}</span>
						</button>
					</div>
				</div>

				<div class="flex gap-1 items-center shrink-0 ml-auto">
					<UButton color="error" icon="i-lucide-circle-stop" class="cursor-pointer px-1.5 md:px-2.5" aria-label="Stop timer" :loading="pending" @click="stopFlow">
						<span class="hidden md:inline">Stop</span>
					</UButton>
					<UButton color="neutral" variant="subtle" icon="i-lucide-arrow-left-right" class="cursor-pointer px-1.5 md:px-2.5" aria-label="Switch bucket" :disabled="pending" @click="() => { startOpen = true }">
						<span class="hidden md:inline">Switch</span>
					</UButton>
					<UDropdownMenu :items="moreItems">
						<UButton color="neutral" variant="ghost" icon="i-lucide-circle-ellipsis" square class="cursor-pointer" aria-label="More timer actions" :disabled="pending" />
					</UDropdownMenu>
				</div>
			</div>

			<FlowAdjustModal v-model:open="adjustOpen" :flow="data" :buckets="buckets ?? []" :tags="availableTags" :tag-read="tagRead" :report-refusal="reportRefusal" @saved="refreshAll" />
			<FlowSplitModal v-model:open="splitOpen" :flow="data" :buckets="buckets ?? []" :report-refusal="reportRefusal" @saved="refreshAll" />
		</div>
		<div v-else class="flex gap-3 items-center">
			<UButton icon="i-lucide-play" size="lg" class="cursor-pointer" @click="() => { startOpen = true }">Start</UButton>
			<span class="text-muted text-sm sm:text-base">Nothing running</span>
		</div>

		<FlowStartModal v-model:open="startOpen" :buckets="buckets ?? []" :tags="availableTags" :tag-read="tagRead" :shown="shownTimer" :report-refusal="reportRefusal" @saved="refreshAll" />
	</ClientOnly>
</template>

<script lang="ts" setup>
import type { DropdownMenuItem } from "@nuxt/ui";
import { useTimestamp, useIntervalFn } from "@vueuse/core";
import type { Tag } from "~~/shared/types/service/Tag";
import type { Bucket } from "~~/shared/types/service/Bucket";
import type { CurrentFlowView } from "~~/shared/types/view/CurrentFlowView";
import type { IActionResult } from "~~/shared/types/view/interfaces/IActionResult";
import type { ShownTimer, TagCatalogRead } from "~/composables/useTimerRefusal";

const props = defineProps<{
	/** Show at most this many tag chips and count the rest; every tag when unset. */
	maxTags?: number;
}>();

// The three ways to change a running timer are different operations on the
// server, so they are three separate controls rather than one edit form:
//
// - Switch (`flow/new`) banks the elapsed time as an entry and starts fresh.
// - Adjust (`flow/replace`) rewrites the timer in place; nothing is banked.
// - Split (`flow/split`) banks time up to a chosen moment and carries on.

const { run, watchFetchError } = useApi();

const { data: buckets, error: bucketsError, refresh: refreshBuckets } = useFetch<Bucket[]>("/api/bucket/all");
watchFetchError(bucketsError, "Couldn't load buckets");
// Names this instance (the header, or the dashboard's timer widget) in the
// keys of the fetches whose `onRequest` it relies on.
const instanceId = useId();
let tagsRequestedAt = 0;
const { data: availableTags, error: tagsError, refresh: refreshTags } = useFetch<Tag[]>("/api/tag/all", {
	// Its own key per instance, like the timer's below: with a shared key only
	// the first instance's `onRequest` runs, and the other's lists would never
	// be stamped as fresh enough to prune with.
	key: `current-flow-tags-${instanceId}`,
	onRequest: () => { tagsRequestedAt = performance.now(); },
});
watchFetchError(tagsError, "Couldn't load tags");
// Each successful tag list with when it was asked for, so a dialog only
// prunes its selection against a list requested after it opened
// (`useDroppedTags`): an older one can predate a tag added elsewhere.
const tagRead = shallowRef<TagCatalogRead | null>(null);
watch(availableTags, (tags) => {
	if (tags != null) tagRead.value = { tags, requestedAt: tagsRequestedAt };
});

// Every read of the timer goes through `timer`, which shows only successful
// answers and never one older than what is on screen (`useTimerReads`).
const timer = useTimerReads();
let fetchRead = 0;
const { data: fetched, refresh, error: flowError } = await useFetch<CurrentFlowView>("/api/flow/current", {
	// A key per instance (the header, and the dashboard's timer widget): with
	// the shared default key, only the first instance's `onRequest` would run,
	// and the other's reads could never be ordered against its own.
	key: `current-flow-${instanceId}`,
	// Nuxt cancels a superseded refresh, so an answer is for the latest request.
	onRequest: () => { fetchRead = timer.begin(); },
});
watchFetchError(flowError, "Couldn't load current timer");
watch(fetched, (view) => { if (view != null) timer.adopt(view, fetchRead); }, { immediate: true });
const data = timer.shown;
const reportRefusal = useTimerRefusal(timer);

// A timer started, stopped or switched elsewhere has banked time the rest of
// the page has not seen: `noteFlow` refreshes it all (#292).
const { noteFlow } = useLiveRefresh();
watch(fetched, (view) => noteFlow(view));

// A timer started or changed on another device can carry a bucket or tag made
// there since these lists loaded, which the chips, Adjust and Split would
// otherwise leave out or show as a bare id (#292). Each unknown id asks for the
// list again once: a bucket since archived is never in the active list.
const catalogAskedFor = new Set<string>();
watch([data, buckets, availableTags], ([view, bucketList, tagList]) => {
	if (view?.Id == null) return;
	const bucketId = view.TimeBucketId;
	if (bucketList != null && bucketId != null && !bucketList.some((bucket) => bucket.Id === bucketId) && !catalogAskedFor.has(`bucket:${bucketId}`)) {
		catalogAskedFor.add(`bucket:${bucketId}`);
		void refreshBuckets();
	}
	const unknownTags = tagList == null ? [] : view.Tags.filter((tagId) => !tagList.some((tag) => tag.Id === tagId) && !catalogAskedFor.has(`tag:${tagId}`));
	if (unknownTags.length > 0) {
		for (const tagId of unknownTags) catalogAskedFor.add(`tag:${tagId}`);
		void refreshTags();
	}
});

// The readout only shows whole seconds, so tick once a second rather than on
// every animation frame (VueUse's default scheduler, useRafFn).
const timeStamp = useTimestamp({ scheduler: (tick) => useIntervalFn(tick, 1000) });

const startOpen = ref(false);
const adjustOpen = ref(false);
const splitOpen = ref(false);
const pending = ref(false);

const anyModalOpen = computed(() => startOpen.value || adjustOpen.value || splitOpen.value);

// Adjust and Split are drafts for one timer: once a successful read shows
// another (or none), close them rather than send that draft for the new one. This also
// clears the flag when the timer stops and the dialogs unmount with the card,
// which would otherwise hold the 30-second refresh below. Adjust is guarded by
// the segment id, so an in-place start edit elsewhere keeps it open; Split is
// guarded by the start.
watch(() => data.value?.Id, () => {
	adjustOpen.value = false;
	splitOpen.value = false;
});
watch(() => data.value?.StartTime, () => { splitOpen.value = false; });

defineShortcuts({
	meta_s: () => startOpen.value = true,
});

useIntervalFn(() => {
	if (!anyModalOpen.value) refresh();
}, 30000);

const moreItems: DropdownMenuItem[] = [
	{ label: "Adjust timer…", icon: "i-lucide-square-pen", onSelect: () => { adjustOpen.value = true; } },
	{ label: "Split timer…", icon: "i-lucide-scissors", onSelect: () => { splitOpen.value = true; } },
];

const flowTags = computed(() => {
	// Distinct: two concurrent adds can store a tag on the timer twice (FlowService).
	const ids = [...new Set(data.value?.Tags ?? [])];
	const all = availableTags.value ?? [];
	return ids
		.map((id) => all.find((tag) => tag.Id === id))
		.filter((tag): tag is Tag => tag != null);
});

/** The chips shown, at most `maxTags` of them; the rest are counted, and the chips open the Adjust dialog, which lists them all. */
const shownTags = computed(() => props.maxTags == null ? flowTags.value : flowTags.value.slice(0, props.maxTags));
const hiddenTagCount = computed(() => flowTags.value.length - shownTags.value.length);

/**
 * The chips' button is named for its action and then for what it shows, in
 * order, so a screen reader hears the codes and the count a sighted user sees
 * (WCAG 2.5.3).
 */
const tagsLabel = computed(() => {
	const shown = shownTags.value.map((tag) => tag.Code);
	const more = hiddenTagCount.value > 0 ? [`+${hiddenTagCount.value} more`] : [];
	return ["Edit tags", ...shown, ...more].join(" ");
});

const displayTime = computed(() => {
	if (!data.value || data.value.StartTime == null) return "";

	return formatFlowDuration(timeStamp.value, data.value.StartTime);
});

/** The timer on screen, which Stop and Switch act on; `null` when nothing is running. */
const shownTimer = computed<ShownTimer>(() => data.value?.Id != null ? { Id: data.value.Id, StartTime: data.value.StartTime } : null);

/** What the timer is for: its description, or the bucket's name when it has none. */
const title = computed(() => {
	if (data.value == null) return "";

	return data.value.Description || data.value.TimeBucketName || "";
});

/** Every page's data can depend on the timer (today's entries, goal progress), so refresh it all. */
async function refreshAll() {
	await refreshNuxtData();
}

async function stopFlow() {
	if (pending.value) return;

	// No guard: Stop ends whatever is running when it arrives, even a timer
	// started in another tab or on another device since the last refresh.
	const shown = shownTimer.value;
	// Held through the refusal check too, so Stop can't be sent again meanwhile.
	pending.value = true;
	try {
		const result = await run(() => $fetch<IActionResult<null>>("/api/flow/stop", {
			method: "POST",
		}), { errorTitle: "Couldn't stop timer" });

		if (result == null) return;

		if (!result.Success) {
			await reportRefusal(shown, "Couldn't stop timer", result.Message, "none");
			return;
		}

		await refreshAll();
	} finally {
		pending.value = false;
	}
}

const borderStyle = computed(() => {
	const color = data.value?.TimeBucketColor ?? "#000000";
	return { borderColor: color, backgroundColor: `color-mix(in oklab, ${color} var(--th-tint), var(--ui-bg))` };
});
</script>
