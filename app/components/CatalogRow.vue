<template>
	<NuxtLink
		:to="to"
		class="grid grid-cols-[auto_3.5rem_minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 transition-colors motion-reduce:transition-none hover:bg-elevated focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
		:aria-label="label"
	>
		<span class="size-3 rounded-[3px]" :style="{ backgroundColor: color }" aria-hidden="true" />
		<span class="display truncate text-base font-semibold" :style="{ color }">{{ code }}</span>
		<span class="min-w-0">
			<span class="block truncate text-sm font-medium text-highlighted">{{ name }}</span>
			<span v-if="$slots.details" class="block truncate text-xs text-muted"><slot name="details" /></span>
		</span>
		<span class="flex items-center gap-3 text-muted">
			<slot name="trailing" />
			<UIcon name="i-lucide-chevron-right" class="size-4" aria-hidden="true" />
		</span>
	</NuxtLink>
</template>

<script setup lang="ts">
// One row of a catalog list (buckets, goals, tags): colour chip, code, name
// and a line of detail, the whole row a link to the edit form.
defineProps<{
	to: string;
	code: string;
	name: string;
	color: string;
	/** The row's accessible name, e.g. "Edit bucket Work". */
	label: string;
}>();
</script>
