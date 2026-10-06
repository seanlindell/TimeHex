<template>
	<section v-if="deletedBuckets?.length" class="flex flex-col gap-2">
		<CollapsibleTitle v-model:open="deletedOpen" size="md">Deleted buckets</CollapsibleTitle>
		<UCollapsible :open="deletedOpen" :unmount-on-hide="false">
			<template #content>
				<div class="panel overflow-hidden">
					<div class="deleted-grid px-3 py-1.5 text-xs text-muted border-b border-default" aria-hidden="true">
						<span />
						<span>Code</span>
						<span>Name</span>
						<span class="hidden sm:block">Entries</span>
						<span />
					</div>
					<ul class="divide-y divide-muted">
						<li v-for="bucket in deletedBuckets" :key="bucket.Id" class="deleted-grid items-center px-3 py-1.5">
							<span class="size-3 rounded-sm shrink-0 opacity-60" :style="{ backgroundColor: bucket.Color }" aria-hidden="true" />
							<span class="readout text-sm font-semibold opacity-70" :style="{ color: bucket.Color }">{{ bucket.Code }}</span>
							<span class="text-sm text-muted truncate">{{ bucket.Name }}</span>
							<span class="readout text-sm text-muted hidden sm:block">{{ entryCounts[bucket.Id] ?? "…" }}</span>
							<div class="flex justify-end gap-1">
								<ConfirmationPopup :title="'Restore Bucket'" :body="'Are you sure you want to restore this bucket? You will be able to start new timers with it again.'" @confirm="async () => await restoreBucket(bucket.Id)">
									<UButton icon="i-lucide-archive-restore" aria-label="Restore bucket" size="xs" variant="outline" color="neutral" />
								</ConfirmationPopup>
								<ConfirmationPopup :title="'Permanently Delete Bucket'" :body="permanentDeleteBody(bucket.Id)" @confirm="async () => await permanentlyDeleteBucket(bucket.Id)">
									<UButton icon="i-lucide-trash-2" aria-label="Permanently delete bucket" size="xs" variant="outline" color="error" :disabled="entryCounts[bucket.Id] == undefined" />
								</ConfirmationPopup>
							</div>
						</li>
					</ul>
				</div>
			</template>
		</UCollapsible>
	</section>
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

<style scoped>
.deleted-grid {
	display: grid;
	grid-template-columns: 1rem 4rem minmax(0, 1fr) 4.5rem;
	column-gap: 0.75rem;
}
@media (min-width: 640px) {
	.deleted-grid {
		grid-template-columns: 1rem 5rem minmax(0, 1fr) 4rem 4.5rem;
	}
}
</style>
