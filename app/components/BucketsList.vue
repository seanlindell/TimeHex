<template>
	<div class="grid grid-cols-2 sm:grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-3 sm:gap-4">
		<CatalogCard
			v-for="bucket in buckets"
			:key="bucket.Id"
			:to="`/bucket/${bucket.Id}`"
			:label="`Edit bucket ${bucket.Code} ${bucket.Name}`"
			:code="bucket.Code"
			:name="bucket.Name"
			:color="bucket.Color"
		/>
	</div>
	<EmptyState
		v-if="buckets?.length === 0"
		icon="i-lucide-archive"
		title="No buckets yet"
		body="A bucket is a kind of time: sleep, work, exercise. Every entry goes into one, and goals are set on them."
	/>
</template>

<script setup lang="ts">
import type { Bucket } from "~~/shared/types/service/Bucket";

const { watchFetchError } = useApi();
const { data: buckets, error: bucketsError } = useFetch<Bucket[]>("/api/bucket/all");
watchFetchError(bucketsError, "Couldn't load buckets");
</script>
