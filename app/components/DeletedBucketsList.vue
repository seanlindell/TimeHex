<template>
	<div v-if="deletedBuckets?.length" class="mt-8">
		<CollapsibleTitle v-model:open="deletedOpen" align="start">Deleted buckets</CollapsibleTitle>
		<UCollapsible :open="deletedOpen" :unmount-on-hide="false">
			<template #content>
				<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-3">
					<div v-for="bucket in deletedBuckets" :key="bucket.Id" class="surface flex items-center gap-3.5 p-3.5 border-dashed">
						<span class="flex size-12 shrink-0 items-center justify-center rounded-full text-sm font-semibold opacity-60" :style="{ backgroundColor: bucket.Color, color: textColorOn(bucket.Color) }" aria-hidden="true">{{ bucket.Code }}</span>
						<span class="flex min-w-0 flex-1 flex-col">
							<span class="font-medium text-default truncate">{{ bucket.Name }}</span>
							<span class="text-xs text-muted">{{ entryCounts[bucket.Id] == null ? "Counting entries…" : `${entryCounts[bucket.Id]} ${entryCounts[bucket.Id] === 1 ? "entry" : "entries"}` }}</span>
						</span>
						<div class="flex items-center gap-1">
							<ConfirmationPopup :title="'Restore bucket'" :body="'Restore this bucket? You will be able to start new timers with it again.'" @confirm="async () => await restoreBucket(bucket.Id)">
								<UButton icon="i-lucide-archive-restore" aria-label="Restore bucket" variant="ghost" color="neutral" square />
							</ConfirmationPopup>
							<ConfirmationPopup :title="'Permanently delete bucket'" :body="permanentDeleteBody(bucket.Id)" @confirm="async () => await permanentlyDeleteBucket(bucket.Id)">
								<UButton icon="i-lucide-trash-2" aria-label="Permanently delete bucket" variant="ghost" color="error" square :disabled="entryCounts[bucket.Id] == undefined" />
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
