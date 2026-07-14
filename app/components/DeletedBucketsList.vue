<template>
	<div v-if="deletedBuckets?.length" class="mt-8">
		<div class="flex items-center justify-center gap-2 cursor-pointer select-none" @click="deletedOpen = !deletedOpen">
			<h2 class="text-2xl font-bold text-center">Deleted Buckets</h2>
			<UIcon
				name="i-heroicons:chevron-down"
				size="35"
				:class="[
					'transition-transform duration-300',
					deletedOpen ? 'rotate-180' : 'rotate-0'
				]"
			/>
		</div>
		<UCollapsible :open="deletedOpen" :unmount-on-hide="false">
			<template #content>
				<div class="flex gap-2 flex-wrap justify-center py-2">
					<div v-for="bucket in deletedBuckets" :key="bucket.Id" :style="{ borderColor: bucket.Color }" class="md:p-2 rounded-xl border-4 md:m-3 opacity-60">
						<div class="flex flex-col gap-4 p-3 md:min-w-40 min-w-27">
							<div class="md:text-5xl text-4xl font-bold text-center" :style="'color: ' + bucket.Color">{{ bucket.Code }}</div>
							<div class="lg:text-2xl md:text-xl text-sm font-bold text-center">{{ bucket.Name }}</div>
							<ConfirmationPopup :title="'Restore Bucket'" :body="'Are you sure you want to restore this bucket? You will be able to start new timers with it again.'" @confirm="async () => await restoreBucket(bucket.Id)">
								<UButton size="xl" class="cursor-pointer w-full justify-center" variant="outline" color="neutral">Restore</UButton>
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
import type { IActionResult } from "~~/shared/types/view/interfaces/IActionResult";

const { run, watchFetchError } = useApi();

const deletedOpen = ref(false);

const { data: deletedBuckets, error: deletedBucketsError } = useFetch<Bucket[]>("/api/bucket/alldeleted");
watchFetchError(deletedBucketsError, "Couldn't load deleted buckets");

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
</script>
