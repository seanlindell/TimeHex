<template>
	<div class="min-h-dvh flex flex-col items-center justify-center px-4 py-10">
	<div class="w-full max-w-md">
		<NuxtLink to="/" class="flex items-center justify-center gap-2.5 mb-8 rounded-full focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary" aria-label="TimeHex home">
			<span class="flex size-10 items-center justify-center rounded-full paint-brand" aria-hidden="true"><UIcon name="i-lucide-hexagon" class="size-5" /></span>
			<span class="text-2xl font-semibold tracking-tight text-highlighted">TimeHex</span>
		</NuxtLink>
		<div class="surface p-6 md:p-8">
			<h1 class="text-2xl font-semibold tracking-tight text-highlighted">{{ title }}</h1>
			<p v-if="subtitle" class="text-sm text-muted mt-1">{{ subtitle }}</p>
			<div class="mt-6">
				<slot />
			</div>
		</div>
		<div v-if="$slots.footer" class="mt-5 text-center text-sm text-muted">
			<slot name="footer" />
		</div>
	</div>
	</div>
</template>

<script setup lang="ts">
// The centred rounded surface every auth screen sits in, with the wordmark
// above it and the page's one h1 inside it.
defineProps<{ title: string; subtitle?: string }>();
</script>
