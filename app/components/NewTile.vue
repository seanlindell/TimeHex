<template>
	<NuxtLink
		:to="to"
		class="flex min-h-36 flex-col items-center justify-center gap-2 rounded-tile border-2 border-dashed border-accented text-muted hover:border-primary hover:text-primary transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
		:aria-label="label"
	>
		<UIcon name="i-lucide-plus" class="size-6" aria-hidden="true" />
		<span class="text-sm font-medium">{{ text }}</span>
	</NuxtLink>
</template>

<script setup lang="ts">
// The dashed "New" tile at the end of a catalog grid.
defineProps<{ to: string; text: string; label: string }>();
</script>
