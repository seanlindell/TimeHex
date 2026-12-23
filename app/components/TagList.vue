<template>
	<div class="flex gap-2 flex-wrap justify-center">
		<div v-for="tag in tags" :key="tag.Id" class="max-w-full min-w-0">

			<NuxtLink :to="`/tag/${tag.Id}`" :style="{ borderColor: tag.Color }" class="block max-w-full min-w-0 md:p-2 rounded-xl border-4 md:m-3 cursor-pointer hover:bg-elevated focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary" :aria-label="`Edit tag ${tag.Code} ${tag.Name}`">
				<div class="flex items-center justify-between gap-1 min-w-0">
					<div class="flex flex-col gap-2 p-3 md:min-w-40 min-w-27 max-w-full min-w-0">
						<div class="md:text-5xl text-2xl font-bold text-center wrap-anywhere" :style="'color: ' + tag.Color">{{ tag.Code }}</div>
						<!-- A real space, so the text reads "CODE Name" like the aria-label (WCAG 2.5.3, axe label-content-name-mismatch). A flex column does not render it. -->
						{{ " " }}
						<div class="lg:text-2xl md:text-xl text-sm font-bold text-center wrap-anywhere">{{ tag.Name }}</div>
					</div>

					<div class="flex gap-4 justify-end items-center shrink-0">
						<!-- Sized by breakpoint in CSS: a size read from the window in script differs between the server and the browser (#246). -->
						<Icon :style="{color: tag.Color}" name="i-lucide-tag" class="text-[25px] md:text-[50px]" aria-hidden="true" />
					</div>
				</div>
			</NuxtLink>
		</div>
	</div>
</template>

<script setup lang="ts">
import type { Tag } from "~~/shared/types/service/Tag";

const { watchFetchError } = useApi();
const { data: tags, error: tagsError } = useFetch<Tag[]>("/api/tag/all");
watchFetchError(tagsError, "Couldn't load tags");
</script>
