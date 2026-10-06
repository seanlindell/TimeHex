<template>
	<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
		<CatalogTile
			v-for="tag in tags"
			:key="tag.Id"
			:to="`/tag/${tag.Id}`"
			:code="tag.Code"
			:name="tag.Name"
			:color="tag.Color"
			:label="`Edit tag ${tag.Name}`"
		>
			<template #trailing>
				<UIcon name="i-lucide-tag" class="size-5 text-dimmed" aria-hidden="true" />
			</template>
		</CatalogTile>
		<NewTile to="/tag" text="New tag" label="Create tag" />
	</div>
</template>

<script setup lang="ts">
import type { Tag } from "~~/shared/types/service/Tag";

const { watchFetchError } = useApi();
const { data: tags, error: tagsError } = useFetch<Tag[]>("/api/tag/all", { key: "tags-all" });
watchFetchError(tagsError, "Couldn't load tags");
</script>
