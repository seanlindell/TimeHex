<template>
	<header class="flex items-center justify-between gap-4 mb-6">
		<div class="min-w-0">
			<h1 class="text-2xl md:text-3xl font-semibold tracking-tight text-highlighted truncate">{{ title }}</h1>
			<p v-if="subtitle" class="text-sm text-muted mt-0.5">{{ subtitle }}</p>
		</div>
		<div v-if="$slots.action" class="shrink-0">
			<slot name="action" />
		</div>
	</header>
</template>

<script setup lang="ts">
// The minimal header every page opens with: its title, and at most one action.
defineProps<{
	title: string;
	subtitle?: string;
}>();
</script>
