<template>
	<div v-if="deletedBuckets?.length" class="mt-8">
		<CollapsibleTitle v-model:open="deletedOpen" align="start">Deleted buckets</CollapsibleTitle>
		<UCollapsible :open="deletedOpen" :unmount-on-hide="false">
			<template #content>
				<div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 md:gap-4 pt-3">
					<div v-for="bucket in deletedBuckets" :key="bucket.Id" class="surface flex flex-col overflow-hidden border-dashed">
						<span class="relative block h-16 opacity-50" :style="{ backgroundColor: bucket.Color }" aria-hidden="true" />
						<span class="relative flex min-w-0 flex-col px-3.5 pt-7 pb-2">
							<span class="absolute left-3.5 -top-5 flex h-10 min-w-10 items-center justify-center rounded-full border border-default bg-elevated px-2.5 text-xs font-semibold text-highlighted tabular" aria-hidden="true">{{ bucket.Code }}</span>
							<span class="font-medium text-default truncate">{{ bucket.Name }}</span>
							<span class="text-xs text-muted">{{ entryCounts[bucket.Id] == null ? "Counting entries…" : `${entryCounts[bucket.Id]} ${entryCounts[bucket.Id] === 1 ? "entry" : "entries"}` }}</span>
						</span>
						<div class="flex items-center gap-1 px-2 pb-2">
							<ConfirmationPopup title="Restore bucket" body="Restore this bucket? You will be able to start new timers with it again." confirm-label="Restore" tone="neutral" @confirm="async () => await restoreBucket(bucket.Id)">
								<UButton icon="i-lucide-archive-restore" size="sm" variant="ghost" color="neutral" :aria-label="`Restore bucket ${bucket.Name}`">Restore</UButton>
							</ConfirmationPopup>
							<ConfirmationPopup title="Permanently delete bucket" :body="permanentDeleteBody(bucket.Id)" confirm-label="Delete for good" @confirm="async () => await permanentlyDeleteBucket(bucket.Id)">
								<UButton icon="i-lucide-trash-2" size="sm" variant="ghost" color="error" square class="ml-auto" :aria-label="`Permanently delete bucket ${bucket.Name}`" :disabled="entryCounts[bucket.Id] == undefined" />
							</ConfirmationPopup>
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
