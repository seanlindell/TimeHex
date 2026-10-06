<template>
	<div class="panel overflow-hidden">
		<div class="catalog-grid px-3 py-1.5 text-xs text-muted border-b border-default" aria-hidden="true">
			<span />
			<span>Code</span>
			<span>Name</span>
			<span class="hidden sm:block">Colour</span>
			<span />
		</div>
		<ul v-if="tags && tags.length > 0" class="divide-y divide-muted">
			<li v-for="tag in tags" :key="tag.Id">
				<NuxtLink :to="`/tag/${tag.Id}`" class="catalog-grid items-center px-3 py-2 hover:bg-elevated focus-ring transition-colors motion-reduce:transition-none" :aria-label="`Edit tag ${tag.Name}`">
					<Icon name="i-lucide-tag" :size="14" :style="{ color: tag.Color }" aria-hidden="true" />
					<span class="readout text-sm font-semibold" :style="{ color: tag.Color }">{{ tag.Code }}</span>
					<span class="text-sm text-highlighted truncate">{{ tag.Name }}</span>
					<span class="readout text-xs text-muted hidden sm:block">{{ tag.Color }}</span>
					<UIcon name="i-lucide-chevron-right" class="size-4 text-dimmed justify-self-end" aria-hidden="true" />
				</NuxtLink>
			</li>
		</ul>
		<p v-else-if="tags" class="px-3 py-6 text-sm text-muted text-center">No tags yet.</p>
	</div>
</template>

<script setup lang="ts">
import type { Tag } from "~~/shared/types/service/Tag";

const { watchFetchError } = useApi();
const { data: tags, error: tagsError } = useFetch<Tag[]>("/api/tag/all");
watchFetchError(tagsError, "Couldn't load tags");
</script>

<style scoped>
/* A phone drops the hex column; the code and the name are what identify a row. */
.catalog-grid {
	display: grid;
	grid-template-columns: 1rem 4rem minmax(0, 1fr) 1.25rem;
	column-gap: 0.75rem;
}
@media (min-width: 640px) {
	.catalog-grid {
		grid-template-columns: 1rem 5rem minmax(0, 1fr) 6rem 1.5rem;
	}
}
</style>
