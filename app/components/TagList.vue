<template>
	<div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 md:gap-4">
		<CatalogTile
			v-for="tag in tags"
			:key="tag.Id"
			:to="`/tag/${tag.Id}`"
			:code="tag.Code"
			:name="tag.Name"
			:color="tag.Color"
			:label="`Edit tag ${tag.Name}`"
		>
			<template #detail>Tag</template>
			<template #trailing>
				<UIcon name="i-lucide-tag" class="size-5" aria-hidden="true" />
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
