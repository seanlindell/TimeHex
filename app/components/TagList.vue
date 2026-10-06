<template>
	<div class="surface divide-y divide-default overflow-hidden">
		<CatalogRow
			v-for="tag in tags"
			:key="tag.Id"
			:to="`/tag/${tag.Id}`"
			:code="tag.Code"
			:name="tag.Name"
			:color="tag.Color"
			:label="`Edit tag ${tag.Name}`"
		>
			<template #trailing>
				<UIcon name="i-lucide-tag" class="size-4" :style="{ color: tag.Color }" aria-hidden="true" />
			</template>
		</CatalogRow>
		<p v-if="tags != null && tags.length === 0" class="px-4 py-6 text-sm text-muted">No tags yet.</p>
	</div>
</template>

<script setup lang="ts">
import type { Tag } from "~~/shared/types/service/Tag";

const { watchFetchError } = useApi();
const { data: tags, error: tagsError } = useFetch<Tag[]>("/api/tag/all");
watchFetchError(tagsError, "Couldn't load tags");
</script>
