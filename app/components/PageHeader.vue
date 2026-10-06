<template>
	<div class="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
		<div class="min-w-0">
			<p v-if="context" class="text-sm text-muted">{{ context }}</p>
			<h1 class="display text-2xl md:text-3xl font-semibold text-highlighted"><slot name="title">{{ title }}</slot></h1>
			<p v-if="description" class="mt-1 max-w-prose text-sm text-muted">{{ description }}</p>
		</div>
		<div v-if="$slots.actions" class="flex flex-wrap items-center gap-2">
			<slot name="actions" />
		</div>
	</div>
</template>

<script setup lang="ts">
// The one page heading: a display-face title, an optional line of context
// above it and a sentence below, with the page's actions on the right.
withDefaults(defineProps<{
	title?: string;
	context?: string;
	description?: string;
}>(), { title: "", context: undefined, description: undefined });
</script>
