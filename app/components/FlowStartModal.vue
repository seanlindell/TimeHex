<template>
	<UModal v-model:open="open" :title="title" :description="hint">
		<template #body>
			<div class="flex flex-col gap-3">
				<UFormField label="Description">
					<UInput v-model="description" placeholder="What are you working on?" class="w-full" />
				</UFormField>
				<UFormField v-if="tags.length > 0" label="Tags">
					<USelect v-model="tagIds" :multiple="true" :items="tags" value-key="Id" label-key="Name" placeholder="Tags" class="w-full" />
				</UFormField>
				<BucketSelector :buckets="buckets" @bucket-selected="(bucketId: number | undefined) => start(bucketId)" />
			</div>
		</template>
	</UModal>
</template>

<script lang="ts" setup>
import type { Tag } from "~~/shared/types/service/Tag";
import type { Bucket } from "~~/shared/types/service/Bucket";
import type { IActionResult } from "~~/shared/types/view/interfaces/IActionResult";

/**
 * Starts a timer in a chosen bucket (`flow/new`). Picking the bucket is the
 * submit. In `switch` mode a timer is already running: the server banks it as
 * an entry first, so the fields start empty either way — a switch is a new
 * block, not an edit of the old one.
 */
const props = defineProps<{
	buckets: Bucket[];
	tags: Tag[];
	mode: "start" | "switch";
}>();

const emit = defineEmits<{ saved: [] }>();

const open = defineModel<boolean>("open", { required: true });

const { run } = useApi();

const description = ref("");
const tagIds = ref<number[]>([]);
const pending = ref(false);

watch(open, (isOpen) => {
	if (isOpen) {
		description.value = "";
		tagIds.value = [];
	}
});

const title = computed(() => props.mode === "switch" ? "Switch bucket" : "Start tracking");
const hint = computed(() => props.mode === "switch"
	? "Saves the current timer as an entry, then starts a new one in the bucket you pick."
	: "Pick the bucket to start the timer in.");

async function start(bucketId: number | undefined) {
	if (bucketId == null || pending.value) return;

	const result = await run(() => $fetch<IActionResult<null>>("/api/flow/new", {
		method: "POST",
		body: {
			timeBucketId: bucketId,
			description: description.value,
			newTags: tagIds.value,
		},
	}), { pending, errorTitle: "Couldn't start timer" });

	if (result == null) return;

	open.value = false;
	emit("saved");
}
</script>
