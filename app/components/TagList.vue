<template>
	<div class="grid grid-cols-2 sm:grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-3 sm:gap-4">
		<CatalogCard
			v-for="tag in tags"
			:key="tag.Id"
			:to="`/tag/${tag.Id}`"
			:label="`Edit tag ${tag.Code} ${tag.Name}`"
			:code="tag.Code"
			:name="tag.Name"
			:color="tag.Color"
		>
			<Icon :style="{ color: tag.Color }" name="i-lucide-tag" class="shrink-0 text-2xl" aria-hidden="true" />
		</CatalogCard>
	</div>
	<EmptyState
		v-if="tags?.length === 0"
		icon="i-lucide-tag"
		title="No tags yet"
		body="Tags say more about an entry than its bucket does, such as which project or who it was with. An entry can carry several."
	/>
</template>

<script setup lang="ts">
import type { Tag } from "~~/shared/types/service/Tag";

const { watchFetchError } = useApi();
const { data: tags, error: tagsError } = useFetch<Tag[]>("/api/tag/all");
watchFetchError(tagsError, "Couldn't load tags");
</script>
