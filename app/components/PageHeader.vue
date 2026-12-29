<template>
	<div class="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 mb-5 md:mb-7">
		<div class="min-w-0">
			<h1 class="display text-3xl md:text-4xl text-highlighted wrap-anywhere">{{ title }}</h1>
			<p v-if="description" class="mt-2 text-muted max-w-prose">{{ description }}</p>
		</div>
		<div v-if="$slots.default" class="flex flex-wrap items-center gap-2"><slot /></div>
	</div>
</template>

<script setup lang="ts">
defineProps<{ title: string; description?: string }>();
</script>
