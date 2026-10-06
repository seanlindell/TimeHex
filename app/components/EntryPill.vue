<template>
	<NuxtLink
		:to="`/entry/${entry.id}`"
		class="flex items-stretch overflow-hidden rounded-full border border-default hover:border-accented transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
		:style="{ backgroundColor: tint }"
		:aria-label="`Edit entry ${entry.description}, ${entry.code}, ${entry.when}, ${entry.duration}`"
	>
		<!-- The solid left edge: the bucket's own colour, carrying its code. -->
		<span class="flex w-16 md:w-20 shrink-0 items-center justify-center pl-2 text-xs md:text-sm font-semibold" :style="{ backgroundColor: entry.color, color: textColorOn(entry.color) }" aria-hidden="true">{{ entry.code }}</span>
		<span class="flex min-w-0 flex-1 flex-col justify-center gap-0.5 px-3 md:px-4 py-2.5">
			<span class="font-medium text-highlighted truncate">{{ entry.description }}</span>
			<span v-if="entry.detail" class="text-xs text-default truncate">{{ entry.detail }}</span>
			<span class="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-toned tabular">
				<span v-if="entry.when">{{ entry.when }}</span>
				<TagChip v-for="tag in entry.tags" :key="tag.id" :tag="{ Id: tag.id, Code: tag.code, Color: tag.color }" size="sm" />
			</span>
		</span>
		<span class="flex shrink-0 items-center pr-5 md:pr-6 text-base md:text-lg font-semibold tabular text-highlighted">{{ entry.duration }}</span>
	</NuxtLink>
</template>

<script setup lang="ts">
/**
 * An entry as a pill: the bucket colour as a solid left edge that carries the
 * code, a 15% tint of it as the fill, then the description, the time range,
 * the tag chips and the duration. Links to the entry's form.
 */
const props = defineProps<{
	entry: {
		id: number;
		code: string;
		color: string;
		description: string;
		/** A second line under the description, e.g. the bucket's name. */
		detail?: string;
		/** The time range, already formatted. */
		when: string;
		duration: string;
		tags: { id: number; code: string; color: string }[];
	};
}>();

const tint = computed(() => `color-mix(in oklab, ${props.entry.color} 15%, var(--tiles-surface))`);
</script>
