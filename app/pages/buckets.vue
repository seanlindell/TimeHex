<template>
	<div>
		<PageHeader title="Buckets" description="The kinds of time you track.">
			<UButton to="/bucket" label="Create bucket" icon="i-lucide-plus" size="lg" />
		</PageHeader>
		<BucketsList />
		<DeletedBucketsList />
	</div>
</template>

<script setup lang="ts">
useHead({ title: "Buckets" });
</script>
