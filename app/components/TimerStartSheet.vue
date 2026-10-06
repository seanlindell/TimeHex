<template>
	<UDrawer v-model:open="open" :title="title" :description="hint" :ui="{ container: 'max-w-3xl mx-auto w-full' }">
		<template #body>
			<div class="flex flex-col gap-5 pb-4">
				<UFormField label="Description" name="description" size="xl" class="w-full">
					<UInput v-model="description" size="xl" placeholder="What are you working on?" class="w-full" />
				</UFormField>

				<div v-if="tags.length > 0">
					<div id="start-sheet-tags" class="text-base font-medium text-default mb-2">Tags</div>
					<div class="flex flex-wrap gap-2" role="group" aria-labelledby="start-sheet-tags">
						<TagChip
							v-for="tag in tags"
							:key="tag.Id"
							:tag="tag"
							:selected="tagIds.includes(tag.Id)"
							toggle
							@toggle="toggleTag(tag.Id)"
						/>
					</div>
				</div>

				<div>
					<div class="flex items-center justify-between mb-2">
						<div id="start-sheet-buckets" class="text-base font-medium text-default">Bucket</div>
						<UInput v-if="buckets.length > 8" v-model="search" size="sm" placeholder="Search" icon="i-lucide-search" class="w-40" aria-label="Search buckets" />
					</div>
					<div v-if="filteredBuckets.length > 0" class="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2.5" role="group" aria-labelledby="start-sheet-buckets">
						<BucketTile
							v-for="bucket in filteredBuckets"
							:key="bucket.Id"
							:bucket="bucket"
							size="small"
							:disabled="pending"
							:aria-label="`${mode === 'switch' ? 'Switch to' : 'Start'} ${bucket.Name}`"
							@select="start(bucket.Id)"
						/>
					</div>
					<p v-else class="text-sm text-muted py-6 text-center">
						{{ buckets.length === 0 ? "No buckets yet. Add one in the Library." : "No bucket matches that search." }}
					</p>
				</div>
			</div>
		</template>
	</UDrawer>
</template>

<script setup lang="ts">
/**
 * The timer start sheet: a bottom drawer on every screen size. Picking a
 * bucket is the submit, with whatever description and tags are set at that
 * moment (`flow/new`). When a timer is already running the server banks it as
 * an entry first, so the fields start empty either way — a switch is a new
 * block, not an edit of the old one.
 */
const { open } = useTimerSheet();
const { buckets, tags, isRunning, start: startFlow } = useFlowData();

const description = ref("");
const tagIds = ref<number[]>([]);
const search = ref("");
const pending = ref(false);

watch(open, (isOpen) => {
	if (isOpen) {
		description.value = "";
		tagIds.value = [];
		search.value = "";
	}
});

const mode = computed(() => (isRunning.value ? "switch" : "start"));
const title = computed(() => (mode.value === "switch" ? "Switch timer" : "Start timer"));
const hint = computed(() => mode.value === "switch"
	? "Saves the running timer as an entry, then starts a new one in the bucket you tap."
	: "Tap the bucket to start tracking in.");

const filteredBuckets = computed(() => {
	const needle = search.value.trim().toLowerCase();
	if (needle === "") return buckets.value;
	return buckets.value.filter((bucket) => bucket.Name.toLowerCase().includes(needle) || bucket.Code.toLowerCase().includes(needle));
});

function toggleTag(id: number) {
	tagIds.value = tagIds.value.includes(id) ? tagIds.value.filter((tagId) => tagId !== id) : [...tagIds.value, id];
}

async function start(bucketId: number) {
	if (pending.value) return;

	const started = await startFlow(bucketId, { description: description.value, tagIds: tagIds.value, pending });
	if (started) open.value = false;
}
</script>
