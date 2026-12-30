<template>
	<UModal v-model:open="open" title="Adjust timer" description="The timer keeps running from its start time. Nothing is saved to today's entries.">
		<template #body>
			<div class="flex flex-col gap-4">
				<UFormField label="Bucket" size="xl">
					<USelect v-model="bucketId" :items="bucketOptions" value-key="Id" label-key="Name" size="xl" placeholder="Choose a bucket" class="w-full" />
				</UFormField>
				<UFormField label="Start time" size="xl" :error="startError">
					<InputTimestamp v-model:invalid="invalidTime" v-model="startTime" />
				</UFormField>
				<UFormField label="Description" size="xl">
					<UInput v-model="description" size="xl" placeholder="What are you working on?" class="w-full" />
				</UFormField>
				<UFormField v-if="tags != null && tags.length > 0" label="Tags" size="xl">
					<USelect v-model="tagIds" :multiple="true" :items="tags" value-key="Id" label-key="Name" size="xl" placeholder="Optional" class="w-full" />
				</UFormField>
			</div>
		</template>

		<template #footer="{ close }">
			<div class="flex justify-end gap-3 w-full">
				<UButton size="xl" color="neutral" variant="outline" class="cursor-pointer" @click="close">Cancel</UButton>
				<UButton size="xl" class="cursor-pointer" :disabled="!canSave" :loading="pending" @click="save">Save</UButton>
			</div>
		</template>
	</UModal>
</template>

<script lang="ts" setup>
import type { Tag } from "~~/shared/types/service/Tag";
import { isFlowStartAllowed } from "~~/shared/utils/entryBounds";
import type { Bucket } from "~~/shared/types/service/Bucket";
import type { CurrentFlowView } from "~~/shared/types/view/CurrentFlowView";
import type { IActionResult } from "~~/shared/types/view/interfaces/IActionResult";
import type { ReportRefusal, ShownTimer, TagCatalogRead } from "~/composables/useTimerRefusal";
import { sameIdSet } from "~~/shared/utils/sameIdSet";

/**
 * Corrects the running timer in place (`flow/replace`): the fix for "I started
 * this in the wrong bucket" or "it actually began ten minutes earlier". Unlike
 * Switch and Split, none of the elapsed time is banked as an entry.
 */
const props = defineProps<{
	flow: CurrentFlowView;
	buckets: Bucket[];
	/** The tag catalog; `null`/`undefined` while it isn't loaded. */
	tags: Tag[] | null | undefined;
	/** The last successful tag list and when it was requested, for `useDroppedTags`. */
	tagRead: TagCatalogRead | null;
	reportRefusal: ReportRefusal;
}>();

const emit = defineEmits<{ saved: [] }>();

const open = defineModel<boolean>("open", { required: true });

const { run } = useApi();

const bucketId = ref<number | undefined>(undefined);
const description = ref("");
const tagIds = ref<number[]>([]);
const invalidTime = ref(false);
const startTime = ref(0);
const pending = ref(false);
// The timer the dialog was opened for. Its id goes with the save
// (`expectedFlowId`), so an edit made for it is refused once it has stopped,
// switched or split, rather than written onto the timer running now. The
// header closes the dialog once it shows another segment.
const opened = ref<ShownTimer>(null);
// The tags the dialog opened with, to tell whether the user changed them.
const openedTags = ref<number[]>([]);
// Which opening of the dialog is showing, so an answer that arrives after it
// was closed and opened again leaves the new one alone.
let opening = 0;

// Seed from the flow each time the modal opens, so a cancelled edit never
// leaks into the next one.
watch(open, (isOpen) => {
	if (!isOpen) return;

	opening++;
	opened.value = { Id: props.flow.Id, StartTime: props.flow.StartTime };
	bucketId.value = props.flow.TimeBucketId ?? undefined;
	description.value = props.flow.Description ?? "";
	tagIds.value = [...props.flow.Tags];
	openedTags.value = [...props.flow.Tags];
	startTime.value = props.flow.StartTime ?? Math.floor(Date.now() / 1000);
});

// Ticks while the modal is open: a `Date.now()` read inside the computed would
// only be redone when `startTime` changed, leaving Save disabled for good on a
// start time that has since passed (a server clock a little ahead is enough).
const now = useNowSeconds(open);

const startInFuture = computed(() => startTime.value > now.value);
// The server bounds a new start (`isFlowStartAllowed`); the stored one, sent
// back unchanged, is accepted however long the timer has run.
// Against the start the dialog opened with, the same one `save` compares to:
// an untouched start is left out of the request, so it needs no check.
const startTooEarly = computed(() =>
	startTime.value !== opened.value?.StartTime && !isFlowStartAllowed(startTime.value, now.value));
const startError = computed(() => {
	if (startInFuture.value) return "The start time cannot be in the future.";
	if (startTooEarly.value) return "The start time cannot be more than 31 days ago.";
	return undefined;
});
const canSave = computed(() => !invalidTime.value && bucketId.value != null && !startInFuture.value && !startTooEarly.value);

// A timer started before its bucket was soft-deleted still references that
// bucket; include it as a labelled option so the select does not show its raw
// numeric ID (USE-14). `FlowService.replaceFlow` keeps accepting it unchanged.
const bucketOptions = computed(() => {
	const active = props.buckets.map((bucket) => ({ Id: bucket.Id, Name: bucket.Name }));
	const currentBucketId = props.flow.TimeBucketId;
	if (currentBucketId == null || active.some((bucket) => bucket.Id === currentBucketId)) {
		return active;
	}
	const fallbackName = props.flow.TimeBucketName
		? `${props.flow.TimeBucketName} (deleted)`
		: `Bucket #${currentBucketId} (deleted)`;
	return [{ Id: currentBucketId, Name: fallbackName }, ...active];
});

useDroppedTags(() => props.tagRead, open, tagIds, openedTags);

// True only when the selection differs, as a set, from the tags the dialog
// opened with, so a reorder or an untouched selection sends no `newTags` and
// the server leaves the tags alone. Not the refreshed timer's tags: a tag
// added on another device meanwhile must not be removed by a retry.
const tagsChanged = computed(() => !sameIdSet(openedTags.value, tagIds.value));

async function save() {
	if (!canSave.value || pending.value) return;

	const shown = opened.value;
	const submitted = opening;
	// Held through the refusal check too, so the save can't be sent twice.
	pending.value = true;
	try {
		const result = await run(() => $fetch<IActionResult<null>>("/api/flow/replace", {
			method: "POST",
			body: {
				timeBucketId: bucketId.value,
				description: description.value,
				// Only a start the user changed. Resending the one loaded at open
				// would undo a start edited in place on another device since.
				...(startTime.value !== shown?.StartTime ? { startTime: startTime.value } : {}),
				// The whole set when it changed (an emptied field clears the tags);
				// omitted when unchanged, so the server does not rewrite the rows.
				...(tagsChanged.value ? { newTags: tagIds.value } : {}),
				...(shown?.Id != null ? { expectedFlowId: shown.Id } : {}),
			},
		}), { errorTitle: "Couldn't update timer" });

		if (result == null) return;

		if (!result.Success) {
			// A rejected save is an HTTP 200, so surface the reason here — this
			// is how a client learns the server refused (e.g. an unowned tag).
			// The draft stays; the header closes it if its segment has gone.
			await props.reportRefusal(shown, "Couldn't update timer", result.Message, "id");
			return;
		}

		if (submitted === opening) open.value = false;
		emit("saved");
	} finally {
		pending.value = false;
	}
}
</script>
