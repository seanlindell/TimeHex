<template>
	<NuxtLink
		:to="to"
		class="surface group flex flex-col overflow-hidden hover:border-accented transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
		:aria-label="label"
	>
		<!-- The swatch: the colour itself, with the code badge sitting on its lower edge. -->
		<span class="relative block h-16" :style="{ backgroundColor: color }" aria-hidden="true">
			<span class="absolute left-3.5 -bottom-5 flex h-10 min-w-10 items-center justify-center rounded-full border border-default bg-elevated px-2.5 text-xs font-semibold text-highlighted tabular">{{ code }}</span>
			<span v-if="$slots.trailing" class="absolute right-3 top-3 flex items-center" :style="{ color: textColorOn(color) }"><slot name="trailing" /></span>
		</span>
		<span class="flex min-w-0 flex-col px-3.5 pt-7 pb-3.5">
			<span class="font-medium text-highlighted truncate">{{ name }}</span>
			<span v-if="$slots.detail" class="text-xs text-muted truncate"><slot name="detail" /></span>
		</span>
	</NuxtLink>
</template>

<script setup lang="ts">
/**
 * A catalog row as a small tile: a swatch of the colour, the code in a round
 * badge on its edge, and the name. Used for buckets, goals and tags, which
 * share the name/code/colour trio; the trailing slot takes whatever marks the
 * kind (a star for a favourite goal) and is lettered by contrast on the swatch.
 */
defineProps<{
	to: string;
	code: string;
	name: string;
	color: string;
	label: string;
}>();
</script>
