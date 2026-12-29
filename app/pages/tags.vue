<template>
	<div>
		<PageHeader title="Tags" description="Extra detail you can put on any entry.">
			<UButton to="/tag" label="Create tag" icon="i-lucide-plus" size="lg" />
		</PageHeader>
		<TagList />
	</div>
</template>

<script setup lang="ts">
useHead({ title: "Tags" });
</script>
