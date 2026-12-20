<template>
	<div class="flex gap-2 flex-wrap justify-center">
		<div v-for="bucket in buckets" :key="bucket.Id" class="max-w-full min-w-0">
			<BucketBlock :bucket-block="bucket" />
		</div>
	</div>
</template>

<script setup lang="ts">
import type { Bucket } from "~~/shared/types/service/Bucket";

const { watchFetchError } = useApi();
const { data: buckets, error: bucketsError } = useFetch<Bucket[]>("/api/bucket/all");
watchFetchError(bucketsError, "Couldn't load buckets");
</script>
