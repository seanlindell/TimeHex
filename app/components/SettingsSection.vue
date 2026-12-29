<template>
	<section :id="id" :aria-labelledby="`${id}-title`" class="min-w-0 scroll-mt-24 short:scroll-mt-2 space-y-4 p-4 @min-[36rem]:px-6 @min-[36rem]:py-5">
		<div class="flex flex-wrap items-center justify-between gap-2">
			<h2 :id="`${id}-title`" class="display text-xl" :class="danger ? 'text-error' : 'text-highlighted'">{{ title }}</h2>
			<slot name="action" />
		</div>
		<p v-if="description" class="-mt-2 max-w-prose text-sm text-muted text-pretty">{{ description }}</p>
		<slot />
	</section>
</template>

<script setup lang="ts">
defineProps<{ id: string; title: string; description?: string; danger?: boolean }>();
</script>
