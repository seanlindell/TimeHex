<template>
	<UModal v-model:open="open" :title="title" :description="hint">
		<template #body>
			<div class="flex flex-col gap-3.5">
				<UInput v-model="description" size="xl" placeholder="Description" />
				<USelect v-if="tags != null && tags.length > 0" v-model="tagIds" :multiple="true" :items="tags" value-key="Id" label-key="Name" size="xl" placeholder="Tags" />
				<p v-if="loadingSuggestions" role="status" class="text-muted">Loading bucket suggestions…</p>
				<BucketSelector v-else :buckets="rankedBuckets" :annotations="annotations" @bucket-selected="(bucketId: number | undefined) => start(bucketId)" />
			</div>
		</template>
	</UModal>
</template>

<script lang="ts" setup>
import formatSuggestionWindow from "~/utils/formatSuggestionWindow";
import type { WhatNextView } from "~~/shared/types/view/WhatNextView";
import type { Tag } from "~~/shared/types/service/Tag";
import type { Bucket } from "~~/shared/types/service/Bucket";
import type { IActionResult } from "~~/shared/types/view/interfaces/IActionResult";
import type { ReportRefusal, ShownTimer, TagCatalogRead } from "~/composables/useTimerRefusal";

/**
 * Starts a timer in a chosen bucket (`flow/new`). Picking the bucket is the
 * submit. The server first banks whatever timer is running when the request
 * arrives, so the fields start empty either way — a switch is a new block, not
 * an edit of the old one. No guard is sent: when the timer changed in another
 * tab or on another device, the switch ends that timer now and starts the new
 * one, as switching from it on screen would have.
 */
const props = defineProps<{
	buckets: Bucket[];
	/** The tag catalog; `null`/`undefined` while it isn't loaded. */
	tags: Tag[] | null | undefined;
	/** The timer on screen, which decides the wording; `null` to start one. */
	shown: ShownTimer;
	/** The last successful tag list and when it was requested, for `useDroppedTags`. */
	tagRead: TagCatalogRead | null;
	reportRefusal: ReportRefusal;
}>();

const emit = defineEmits<{ saved: [] }>();

const open = defineModel<boolean>("open", { required: true });

const { run } = useApi();
const { data: suggestions, execute: loadSuggestions } = await useFetch<WhatNextView>("/api/goal/whatnext", { immediate: false });
const rankedBuckets = computed(() => {
	const ranks = new Map(suggestions.value?.Suggestions.map((item, index) => [item.BucketId, index]));
	return [...props.buckets].sort((a, b) => (ranks.get(a.Id) ?? Infinity) - (ranks.get(b.Id) ?? Infinity));
});
const annotations = computed(() => Object.fromEntries(suggestions.value?.Suggestions.map((item) => [
	item.BucketId,
	`${item.Gain > 0 ? "+" : ""}${item.Gain} percentage points in ${formatSuggestionWindow(suggestions.value?.WindowSeconds ?? 1800)}`,
]) ?? []));

const description = ref("");
const tagIds = ref<number[]>([]);
const pending = ref(false);
// Which opening of the dialog is showing, so an answer that arrives after it
// was closed and opened again leaves the new one alone.
let opening = 0;

const loadingSuggestions = ref(true);
let suggestionRequest = 0;

watch(open, async (isOpen) => {
	const request = ++suggestionRequest;
	if (isOpen) {
		opening++;
		description.value = "";
		tagIds.value = [];
		loadingSuggestions.value = true;
		await loadSuggestions();
		// A closed/reopened dialog must wait for its own fresh ranking.
		if (request === suggestionRequest) loadingSuggestions.value = false;
	}
}, { immediate: true });

useDroppedTags(() => props.tagRead, open, tagIds);

const switching = computed(() => props.shown != null);
const title = computed(() => switching.value ? "Switch bucket" : "Start tracking");
const hint = computed(() => switching.value
	? "Saves the current timer as an entry, then starts a new one in the bucket you pick."
	: "Pick the bucket to start the timer in.");

async function start(bucketId: number | undefined) {
	if (bucketId == null || pending.value) return;

	const shown = props.shown;
	const submitted = opening;
	const errorTitle = shown != null ? "Couldn't switch timer" : "Couldn't start timer";
	// Held through the refusal check too, so the request can't be sent twice.
	pending.value = true;
	try {
		const result = await run(() => $fetch<IActionResult<null>>("/api/flow/new", {
			method: "POST",
			body: {
				timeBucketId: bucketId,
				description: description.value,
				newTags: tagIds.value,
			},
		}), { errorTitle });

		if (result == null) return;

		if (!result.Success) {
			// The dialog stays open with what was typed, and the header catches up
			// with what is running.
			await props.reportRefusal(shown, errorTitle, result.Message, "none");
			return;
		}

		if (submitted === opening) open.value = false;
		emit("saved");
	} finally {
		pending.value = false;
	}
}
</script>
