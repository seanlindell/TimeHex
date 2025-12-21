<template>
	<div class="flex gap-2 flex-wrap justify-center">
		<div v-for="bucket in buckets" :key="bucket.id">
			<BucketBlock :bucket-block="bucket" />
		</div>
	</div>
</template>

<script setup lang="ts">
const { data: buckets } = useFetch("/api/bucket/all");
</script>
