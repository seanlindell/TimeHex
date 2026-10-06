<template>
	<NuxtLink
		:to="`/entry/${entry.id}`"
		class="relative flex items-center gap-3 md:gap-4 overflow-hidden rounded-full pl-5 pr-4 py-2.5 md:py-3 border border-default hover:border-accented transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
		:style="{ backgroundColor: tint }"
		:aria-label="`Edit entry ${entry.description}, ${entry.code}, ${entry.start} to ${entry.end}, ${entry.duration}`"
	>
		<span class="absolute inset-y-0 left-0 w-2.5" :style="{ backgroundColor: entry.color }" aria-hidden="true" />
		<span class="flex size-10 md:size-11 shrink-0 items-center justify-center rounded-full text-xs md:text-sm font-semibold" :style="{ backgroundColor: entry.color, color: textColorOn(entry.color) }" aria-hidden="true">{{ entry.code }}</span>
		<span class="flex min-w-0 flex-1 flex-col gap-0.5">
			<span class="font-medium text-highlighted truncate">{{ entry.description }}</span>
			<span class="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted tabular">
				<span>{{ entry.start }} – {{ entry.end }}</span>
				<TagChip v-for="tag in entry.tags" :key="tag.id" :tag="{ Id: tag.id, Code: tag.code, Color: tag.color }" size="sm" />
			</span>
		</span>
		<span class="shrink-0 text-base md:text-lg font-semibold tabular text-highlighted">{{ entry.duration }}</span>
	</NuxtLink>
</template>

<script setup lang="ts">
/**
 * An entry as a pill: the bucket colour as a solid left edge and a 15% tint
 * fill, the code in a round badge, then description, time range, tags and
 * the duration. Links to the entry's form.
 */
const props = defineProps<{
	entry: {
		id: number;
		code: string;
		color: string;
		description: string;
		start: string;
		end: string;
		duration: string;
		tags: { id: number; code: string; color: string }[];
	};
}>();

const tint = computed(() => `color-mix(in oklab, ${props.entry.color} 15%, var(--tiles-surface))`);
</script>
