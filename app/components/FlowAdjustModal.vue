<template>
	<UModal v-model:open="open" title="Adjust timer" description="The timer keeps running from its start time. Nothing is saved to today's entries.">
		<template #body>
			<div class="flex flex-col gap-4">
				<UFormField label="Bucket" size="xl">
					<USelect v-model="bucketId" :items="buckets" value-key="Id" label-key="Name" size="xl" placeholder="Choose a bucket" class="w-full" />
				</UFormField>
				<UFormField label="Start time" size="xl" :error="startInFuture ? 'The start time cannot be in the future.' : undefined">
					<InputTimestamp v-model="startTime" />
				</UFormField>
				<UFormField label="Description" size="xl">
					<UInput v-model="description" size="xl" placeholder="What are you working on?" class="w-full" />
				</UFormField>
				<UFormField v-if="tags.length > 0" label="Tags" size="xl">
					<USelect v-model="tagIds" :multiple="true" :items="tags" value-key="Id" label-key="Name" size="xl" placeholder="Tags" class="w-full" />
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
import type { Bucket } from "~~/shared/types/service/Bucket";
import type { CurrentFlowView } from "~~/shared/types/view/CurrentFlowView";
import type { IActionResult } from "~~/shared/types/view/interfaces/IActionResult";

/**
 * Corrects the running timer in place (`flow/replace`): the fix for "I started
 * this in the wrong bucket" or "it actually began ten minutes earlier". Unlike
 * Switch and Split, none of the elapsed time is banked as an entry.
 */
const props = defineProps<{
	flow: CurrentFlowView;
	buckets: Bucket[];
	tags: Tag[];
}>();

const emit = defineEmits<{ saved: [] }>();

const open = defineModel<boolean>("open", { required: true });

const { run } = useApi();

const bucketId = ref<number | undefined>(undefined);
const description = ref("");
const tagIds = ref<number[]>([]);
const startTime = ref(0);
const pending = ref(false);

// Seed from the flow each time the modal opens, so a cancelled edit never
// leaks into the next one.
watch(open, (isOpen) => {
	if (!isOpen) return;

	bucketId.value = props.flow.TimeBucketId ?? undefined;
	description.value = props.flow.Description ?? "";
	tagIds.value = [...props.flow.Tags];
	startTime.value = props.flow.StartTime ?? Math.floor(Date.now() / 1000);
});

// Ticks while the modal is open: a `Date.now()` read inside the computed would
// only be redone when `startTime` changed, leaving Save disabled for good on a
// start time that has since passed (a server clock a little ahead is enough).
const now = useNowSeconds(open);

const startInFuture = computed(() => startTime.value > now.value);
const canSave = computed(() => bucketId.value != null && !startInFuture.value);

async function save() {
	if (!canSave.value || pending.value) return;

	const result = await run(() => $fetch<IActionResult<null>>("/api/flow/replace", {
		method: "POST",
		body: {
			timeBucketId: bucketId.value,
			description: description.value,
			startTime: startTime.value,
			// Always the whole set: the server replaces the flow's tags with it,
			// so an emptied field clears them.
			newTags: tagIds.value,
		},
	}), { pending, errorTitle: "Couldn't update timer" });

	if (result == null) return;

	open.value = false;
	emit("saved");
}
</script>
