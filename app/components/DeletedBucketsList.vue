<template>
	<div v-if="deletedBuckets?.length" class="mt-8">
		<CollapsibleTitle v-model:open="deletedOpen">Deleted Buckets</CollapsibleTitle>
		<UCollapsible :open="deletedOpen" :unmount-on-hide="false">
			<template #content>
				<div class="flex gap-2 flex-wrap justify-center py-2">
					<div v-for="bucket in deletedBuckets" :key="bucket.Id" :style="{ borderColor: bucket.Color }" class="max-w-full min-w-0 md:p-2 rounded-xl border-4 md:m-3 opacity-60">
						<div class="flex flex-col gap-4 p-3 md:min-w-40 min-w-27 max-w-full min-w-0">
							<div class="md:text-5xl text-4xl font-bold text-center wrap-anywhere" :style="'color: ' + bucket.Color">{{ bucket.Code }}</div>
							<div class="lg:text-2xl md:text-xl text-sm font-bold text-center wrap-anywhere">{{ bucket.Name }}</div>
							<div class="flex justify-center gap-4">
								<ConfirmationPopup :title="'Restore Bucket'" :body="'Are you sure you want to restore this bucket? You will be able to start new timers with it again.'" @confirm="async () => await restoreBucket(bucket.Id)">
									<UButton icon="i-lucide-archive-restore" aria-label="Restore bucket" size="xl" class="cursor-pointer" variant="outline" color="neutral" />
								</ConfirmationPopup>
								<ConfirmationPopup :title="'Permanently Delete Bucket'" :body="permanentDeleteBody(bucket.Id)" @confirm="async () => await permanentlyDeleteBucket(bucket.Id)">
									<UButton icon="i-lucide-trash-2" aria-label="Permanently delete bucket" size="xl" class="cursor-pointer" variant="outline" color="error" :disabled="entryCounts[bucket.Id] == undefined" />
								</ConfirmationPopup>
							</div>
						</div>
					</div>
				</div>
			</template>
		</UCollapsible>
	</div>
</template>

<script setup lang="ts">
import type { Bucket } from "~~/shared/types/service/Bucket";
import type { BucketDeleteImpactView } from "~~/shared/types/view/BucketDeleteImpactView";
import type { IActionResult } from "~~/shared/types/view/interfaces/IActionResult";

const { run, watchFetchError } = useApi();

const deletedOpen = ref(false);
const entryCounts = ref<Record<number, number>>({});

const { data: deletedBuckets, error: deletedBucketsError } = useFetch<Bucket[]>("/api/bucket/alldeleted");
watchFetchError(deletedBucketsError, "Couldn't load deleted buckets");

// The permanent-delete warning must state how many entries go with the bucket,
// so the counts are fetched up front and the delete button stays disabled for
// a bucket until its count is known.
watch(deletedBuckets, async (buckets, _, onCleanup) => {
	entryCounts.value = {};
	if (!buckets?.length) return;

	let current = true;
	onCleanup(() => { current = false; });

	await Promise.all(buckets.map(async (bucket) => {
		const impact = await run(
			() => $fetch<BucketDeleteImpactView | null>(`/api/bucket/deleteimpact/${bucket.Id}`),
			{ errorTitle: "Couldn't load deleted bucket details" },
		);
		// A concurrent restore can make the impact disappear before this fetch.
		if (current && impact != null) entryCounts.value[bucket.Id] = impact.EntryCount;
	}));
}, { immediate: true });

function permanentDeleteBody(bucketId: number) {
	const count = entryCounts.value[bucketId];
	const entries = count === 1 ? "1 entry" : `${count ?? "?"} entries`;
	return `Are you sure you want to permanently delete this bucket? This cannot be undone. Everything that relies on it will be deleted too including ${entries}.`;
}

async function restoreBucket(bucketId: number) {
	const response = await run(
		() => $fetch<IActionResult<null>>("/api/bucket/restore", {
			method: "POST",
			body: {
				id: bucketId,
			},
		}),
		{ errorTitle: "Couldn't restore bucket" },
	);

	if (response?.Success) {
		await refreshNuxtData();
	}
}

async function permanentlyDeleteBucket(bucketId: number) {
	const response = await run(
		() => $fetch<IActionResult<null>>("/api/bucket/permanentdelete", {
			method: "POST",
			body: {
				id: bucketId,
			},
		}),
		{ errorTitle: "Couldn't permanently delete bucket" },
	);

	if (response?.Success) {
		await refreshNuxtData();
	}
}
</script>
