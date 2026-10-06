<template>
	<NuxtLink
		:to="to"
		class="surface flex items-center gap-3.5 p-3.5 hover:border-accented transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
		:aria-label="label"
	>
		<span class="flex size-12 shrink-0 items-center justify-center rounded-full text-sm font-semibold" :style="{ backgroundColor: color, color: textColorOn(color) }" aria-hidden="true">{{ code }}</span>
		<span class="flex min-w-0 flex-1 flex-col">
			<span class="font-medium text-highlighted truncate">{{ name }}</span>
			<span v-if="$slots.detail" class="text-xs text-muted truncate"><slot name="detail" /></span>
		</span>
		<span v-if="$slots.trailing" class="shrink-0 flex items-center"><slot name="trailing" /></span>
	</NuxtLink>
</template>

<script setup lang="ts">
/**
 * A catalog row as a small tile: the colour as a round code badge, the name
 * beside it. Used for buckets, goals and tags, which share the name/code/colour
 * trio; the trailing slot takes whatever marks the kind (a star, a tag).
 */
defineProps<{
	to: string;
	code: string;
	name: string;
	color: string;
	label: string;
}>();
</script>
