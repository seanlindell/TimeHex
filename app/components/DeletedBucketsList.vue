<template>
	<div v-if="deletedBuckets?.length">
		<CollapsibleTitle v-model:open="deletedOpen">Deleted buckets ({{ deletedBuckets.length }})</CollapsibleTitle>
		<UCollapsible :open="deletedOpen" :unmount-on-hide="false">
			<template #content>
				<div class="mt-3 surface divide-y divide-default overflow-hidden">
					<div v-for="bucket in deletedBuckets" :key="bucket.Id" class="grid grid-cols-[auto_3.5rem_minmax(0,1fr)_auto] items-center gap-3 px-4 py-2.5">
						<span class="size-3 rounded-[3px] opacity-60" :style="{ backgroundColor: bucket.Color }" aria-hidden="true" />
						<span class="display truncate text-base font-semibold opacity-60" :style="{ color: bucket.Color }">{{ bucket.Code }}</span>
						<span class="min-w-0">
							<span class="block truncate text-sm font-medium text-highlighted">{{ bucket.Name }}</span>
							<span class="block text-xs text-muted">{{ entryCountLabel(bucket.Id) }}</span>
						</span>
						<span class="flex items-center gap-1.5">
							<ConfirmationPopup :title="'Restore bucket'" :body="'Restore this bucket? You will be able to start new timers with it again.'" @confirm="async () => await restoreBucket(bucket.Id)">
								<UButton icon="i-lucide-archive-restore" aria-label="Restore bucket" class="cursor-pointer" variant="outline" color="neutral" />
							</ConfirmationPopup>
							<ConfirmationPopup :title="'Permanently delete bucket'" :body="permanentDeleteBody(bucket.Id)" @confirm="async () => await permanentlyDeleteBucket(bucket.Id)">
								<UButton icon="i-lucide-trash-2" aria-label="Permanently delete bucket" class="cursor-pointer" variant="outline" color="error" :disabled="entryCounts[bucket.Id] == undefined" />
							</ConfirmationPopup>
						</span>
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
watch(deletedBuckets, async (buckets) => {
	if (!buckets?.length) return;
	await run(async () => {
		const counts = await Promise.all(buckets.map(async (bucket) => {
			const impact = await $fetch<BucketDeleteImpactView>(`/api/bucket/deleteimpact/${bucket.Id}`);
			return [bucket.Id, impact.EntryCount] as const;
		}));
		entryCounts.value = Object.fromEntries(counts);
	}, { errorTitle: "Couldn't load deleted bucket details" });
}, { immediate: true });

function entryCountLabel(bucketId: number) {
	const count = entryCounts.value[bucketId];
	if (count == null) return "Counting entries…";
	return count === 1 ? "1 entry" : `${count} entries`;
}

function permanentDeleteBody(bucketId: number) {
	const count = entryCounts.value[bucketId];
	const entries = count === 1 ? "1 entry" : `${count ?? "?"} entries`;
	return `Permanently delete this bucket? This cannot be undone. Everything that relies on it will be deleted too, including ${entries}.`;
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
