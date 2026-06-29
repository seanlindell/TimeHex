<template>
	<div class="flex gap-2 flex-wrap justify-center">
		<div v-for="tag in tags" :key="tag.Id">

			<div :style="{ borderColor: tag.Color }" class="md:p-2 rounded-xl border-4 md:m-3 cursor-pointer hover:bg-elevated" @click="navigateTo(`/tag/${tag.Id}`)">
				<div class="flex items-center justify-between gap-1">
					<div class="flex flex-col gap-2 p-3 md:min-w-40 min-w-27">
						<div class="md:text-5xl text-2xl font-bold text-center" :style="'color: ' + tag.Color">{{ tag.Code }}</div>
						<div class="lg:text-2xl md:text-xl text-sm font-bold text-center">{{ tag.Name }}</div>
					</div>

					<div class="flex gap-4 justify-end items-center">
						<Icon :style="{color: tag.Color}" class="cursor-pointer" name="i-heroicons:tag-solid" :size="iconSize" @click="navigateTo(`/tag/${tag.Id}`)" />
					</div>
				</div>
			</div>
		</div>
	</div>
</template>

<script setup lang="ts">
import type { Tag } from "~~/shared/types/service/Tag";

const { watchFetchError } = useApi();
const { data: tags, error: tagsError } = useFetch<Tag[]>("/api/tag/all");
watchFetchError(tagsError, "Couldn't load tags");

const { width } = useWindowSize();

const iconSize = computed(() => (width.value > 768 ? 50 : 25));
</script>
