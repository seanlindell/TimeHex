<template>
	<div class="flex flex-col gap-2">
		<div v-for="bucket in buckets" :key="bucket.id">
			<div
				class="flex items-space-between gap-x-2"
				:style="{ color: bucket.color }"
			>
				<div>{{ bucket.name }} - {{ bucket.code }} -</div>
				<div>
					<UButton
						class=""
						:to="{ name: 'bucket-id', params: { id: bucket.id } }"
					>
						Edit Bucket
					</UButton>
				</div>
				<div>
					<UButton class="cursor-pointer" @click="startTimer(bucket.id)"
						>Start Timer</UButton
					>
				</div>
			</div>
		</div>
	</div>
</template>

<script setup lang="ts">
const { data: buckets, refresh } = useFetch("/api/bucket/all");

async function startTimer(bucketId: number) {
	const response = await $fetch("/api/flow/new", {
		method: "POST",
		body: {
			timeBucketId: bucketId,
		},
	});

	await refreshNuxtData();
}
</script>
