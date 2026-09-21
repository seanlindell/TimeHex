<template>
	<figure class="flex flex-col gap-2">
		<img
			v-if="screenshot.src !== null"
			:src="screenshot.src"
			:alt="screenshot.alt"
			loading="lazy"
			class="w-full rounded-lg border border-gray-200 dark:border-gray-700 shadow-md"
		>
		<!-- Until the image is dropped into public/, a labelled box holds its place. -->
		<div
			v-else
			role="img"
			:aria-label="screenshot.alt"
			class="flex aspect-video w-full flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-gray-300 dark:border-gray-600 text-gray-400"
		>
			<UIcon name="heroicons:photo" size="40" />
			<span class="text-sm">Screenshot to add</span>
		</div>
		<figcaption class="text-center text-sm text-gray-600 dark:text-gray-400">{{ screenshot.caption }}</figcaption>
	</figure>
</template>

<script lang="ts" setup>
import type { Screenshot } from "~/utils/marketingCopy";

defineProps<{ screenshot: Screenshot }>();
</script>
