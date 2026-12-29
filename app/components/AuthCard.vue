<template>
	<div class="min-h-screen flex flex-col items-center bg-(--th-shell) px-4 pt-[clamp(2rem,12vh,8rem)] pb-12">
		<NuxtLink to="/" aria-label="TimeHex home" class="flex items-center gap-2.5 mb-8 rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary">
			<BrandMark class="w-10 h-10 text-primary" />
			<span class="display text-3xl text-highlighted" aria-hidden="true"><span class="text-primary">Time</span>Hex</span>
		</NuxtLink>
		<div class="panel w-full max-w-md p-6 sm:p-8">
			<h1 class="display text-3xl text-highlighted">{{ title }}</h1>
			<p v-if="description" class="mt-2 text-muted">{{ description }}</p>
			<div class="mt-6"><slot /></div>
		</div>
	</div>
</template>

<script setup lang="ts">
// The frame of every page seen before signing in, or from a link in an email.
defineProps<{ title: string; description?: string }>();
</script>
