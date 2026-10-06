<template>
	<div class="flex flex-1 flex-col">
		<header class="mx-auto flex h-14 w-full max-w-7xl items-center px-4 md:px-6">
			<BrandWordmark to="/" />
		</header>
		<main class="flex flex-1 items-start justify-center px-4 py-8 md:items-center md:py-12">
			<div class="w-full max-w-sm">
				<h1 class="display text-2xl font-semibold text-highlighted">{{ title }}</h1>
				<p v-if="description" class="mt-1 text-sm text-muted">{{ description }}</p>
				<div class="mt-6 surface p-5 md:p-6">
					<slot />
				</div>
				<div v-if="$slots.footer" class="mt-5 space-y-1.5 text-sm text-muted">
					<slot name="footer" />
				</div>
			</div>
		</main>
	</div>
</template>

<script setup lang="ts">
// The frame every auth screen shares: the wordmark up top, one narrow card.
withDefaults(defineProps<{
	title: string;
	description?: string;
}>(), { description: undefined });
</script>
