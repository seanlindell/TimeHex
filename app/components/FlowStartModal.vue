<template>
	<UModal v-model:open="open" :title="title" :description="hint">
		<template #body>
			<div class="flex flex-col gap-3.5">
				<UInput v-model="description" size="xl" placeholder="Description" />
				<USelect v-if="tags.length > 0" v-model="tagIds" :multiple="true" :items="tags" value-key="Id" label-key="Name" size="xl" placeholder="Tags" />
				<BucketSelector :buckets="buckets" @bucket-selected="(bucketId: number | undefined) => start(bucketId)" />
			</div>
		</template>
	</UModal>
</template>

<script lang="ts" setup>
import type { Tag } from "~~/shared/types/service/Tag";
import type { Bucket } from "~~/shared/types/service/Bucket";
import type { IActionResult } from "~~/shared/types/view/interfaces/IActionResult";
import type { ShownTimer } from "~/composables/useTimerRefusal";

/**
 * Starts a timer in a chosen bucket (`flow/new`). Picking the bucket is the
 * submit. When a timer is shown (a switch) the server banks it as an entry
 * first, so the fields start empty either way — a switch is a new block, not
 * an edit of the old one.
 */
const props = defineProps<{
	buckets: Bucket[];
	tags: Tag[];
	/** The timer on screen, which a switch banks; `null` to start one. */
	shown: ShownTimer;
}>();

const emit = defineEmits<{ saved: [] }>();

const open = defineModel<boolean>("open", { required: true });

const { run } = useApi();
const reportRefusal = useTimerRefusal();

const description = ref("");
const tagIds = ref<number[]>([]);
const pending = ref(false);

watch(open, (isOpen) => {
	if (isOpen) {
		description.value = "";
		tagIds.value = [];
	}
});

const switching = computed(() => props.shown != null);
const title = computed(() => switching.value ? "Switch bucket" : "Start tracking");
const hint = computed(() => switching.value
	? "Saves the current timer as an entry, then starts a new one in the bucket you pick."
	: "Pick the bucket to start the timer in.");

async function start(bucketId: number | undefined) {
	if (bucketId == null || pending.value) return;

	// What the dialog showed goes with the request: a switch banks only the
	// timer on screen, and a start refuses once a timer is running elsewhere.
	const shown = props.shown;
	const errorTitle = shown != null ? "Couldn't switch timer" : "Couldn't start timer";
	const result = await run(() => $fetch<IActionResult<null>>("/api/flow/new", {
		method: "POST",
		body: {
			timeBucketId: bucketId,
			description: description.value,
			newTags: tagIds.value,
			expectedStartTime: shown?.StartTime ?? null,
		},
	}), { pending, errorTitle });

	if (result == null) return;

	if (!result.Success) {
		// The dialog stays open with what was typed. A changed timer turns it
		// into a start or a switch for what is running now, which the title says.
		await reportRefusal(shown, errorTitle, result.Message);
		return;
	}

	open.value = false;
	emit("saved");
}
</script>
